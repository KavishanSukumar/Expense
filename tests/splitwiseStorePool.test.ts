import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import Module from 'node:module';
import {
  SplitPayerEntry,
  SplitExpenseModel,
} from '../src/types/splitwise';
import { SplitwiseCalculationEngine } from '../src/services/SplitwiseCalculationEngine';
import type { SplitwiseStoreService as SplitwiseStoreServiceType } from '../src/services/SplitwiseStoreService';

class ExpoNativeMockRegistry {
  public static readonly memoryFiles = new Map<string, string>();
  public static readonly secureItems = new Map<string, string>();
  private static installed = false;

  public static install(): void {
    if (ExpoNativeMockRegistry.installed) return;
    ExpoNativeMockRegistry.installed = true;

    const moduleAny = Module as unknown as {
      _load: (request: string, parent: unknown, isMain: boolean) => unknown;
    };
    const originalLoad = moduleAny._load;

    moduleAny._load = function mockedLoad(request: string, parent: unknown, isMain: boolean): unknown {
      if (request === 'expo-file-system/legacy') {
        return {
          documentDirectory: 'mock-vault://',
          getInfoAsync: async (uri: string) => ({
            exists: ExpoNativeMockRegistry.memoryFiles.has(uri),
          }),
          readAsStringAsync: async (uri: string) => {
            const val = ExpoNativeMockRegistry.memoryFiles.get(uri);
            if (val === undefined) throw new Error(`File not found: ${uri}`);
            return val;
          },
          writeAsStringAsync: async (uri: string, content: string) => {
            ExpoNativeMockRegistry.memoryFiles.set(uri, content);
          },
        };
      }
      if (request === 'expo-secure-store') {
        return {
          AFTER_FIRST_UNLOCK: 1,
          getItemAsync: async (key: string) => ExpoNativeMockRegistry.secureItems.get(key) ?? null,
          setItemAsync: async (key: string, val: string) => {
            ExpoNativeMockRegistry.secureItems.set(key, val);
          },
          deleteItemAsync: async (key: string) => {
            ExpoNativeMockRegistry.secureItems.delete(key);
          },
        };
      }
      if (request === 'expo-crypto') {
        return {
          CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
          getRandomBytesAsync: async (len: number) => new Uint8Array(crypto.randomBytes(len)),
          digestStringAsync: async (_alg: string, data: string) =>
            crypto.createHash('sha256').update(data).digest('hex'),
        };
      }
      if (request === 'expo-local-authentication') {
        return {
          hasHardwareAsync: async () => false,
          isEnrolledAsync: async () => false,
          authenticateAsync: async () => ({ success: true }),
        };
      }
      return originalLoad.call(this, request, parent, isMain);
    };
  }

  public static getFreshStore(): SplitwiseStoreServiceType {
    ExpoNativeMockRegistry.install();
    ExpoNativeMockRegistry.memoryFiles.clear();
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { SplitwiseStoreService } = require('../src/services/SplitwiseStoreService');
    // Reset singleton cleanly for isolated test runs
    (SplitwiseStoreService as unknown as { instance?: SplitwiseStoreServiceType }).instance = undefined;
    return SplitwiseStoreService.getInstance();
  }
}

describe('SplitwiseStoreService — End-to-End Group Pool Lifecycle, Overdraft Guards & Vault Serialization', () => {
  it('runs complete trip lifecycle: bulk collect -> pure pool spend -> edit capacity -> hybrid spend -> delete guard -> auto-distribute -> vault reload', async () => {
    const store = ExpoNativeMockRegistry.getFreshStore();
    await store.syncCurrentUserProfile('Kavish', '🧔🏽');

    const rahul = await store.addPerson('Rahul', '👨🏽', 'rahul@upi');
    const priya = await store.addPerson('Priya', '👩🏻');
    const amit = await store.addPerson('Amit', '🧑🏽');

    const group = await store.createGroup({
      name: 'Coorg Road Trip',
      type: 'TRIP',
      emoji: '🚗',
      memberIds: ['me', rahul.id, priya.id, amit.id],
      simplifyDebts: true,
    });

    // 1. Bulk collect ₹5,000 from all 4 members = ₹20,000 Pool (held by 'me')
    const bulkTxs = await store.addBulkPoolContributions({
      groupId: group.id,
      contributions: [
        { personId: 'me', amountMinor: 500000 },
        { personId: rahul.id, amountMinor: 500000 },
        { personId: priya.id, amountMinor: 500000 },
        { personId: amit.id, amountMinor: 500000 },
      ],
      method: 'UPI',
      date: '2026-12-10',
      notes: 'Initial trip pool',
    });
    assert.equal(bulkTxs.length, 4);

    let ledger = (await store.getGroupLedger(group.id))!;
    assert.equal(ledger.poolSummary.totalCollectedMinor, 2000000);
    assert.equal(ledger.poolSummary.remainingMinor, 2000000);
    assert.equal(ledger.totalSpentMinor, 0); // Collecting into pool is NOT spending!

    // 2. Spend ₹12,000 from Group Pool on Resort (equal among 4 -> ₹3,000 each)
    const resortShares = SplitwiseCalculationEngine.computeParticipantShares(1200000, 'EQUAL', [
      { personId: 'me', shareInput: 1 },
      { personId: rahul.id, shareInput: 1 },
      { personId: priya.id, shareInput: 1 },
      { personId: amit.id, shareInput: 1 },
    ]);
    const resortExp = await store.addExpense(
      new SplitExpenseModel(
        '',
        group.id,
        'Coffee Estate Stay',
        'STAY',
        1200000,
        'EQUAL',
        [new SplitPayerEntry(SplitwiseCalculationEngine.POOL_PAYER_ID, 1200000)],
        resortShares,
        '2026-12-11'
      )
    );

    ledger = (await store.getGroupLedger(group.id))!;
    assert.equal(ledger.poolSummary.remainingMinor, 800000); // ₹8,000 left
    assert.equal(ledger.totalSpentMinor, 1200000);

    // 3. Attempting to spend ₹9,000 from pool (only ₹8,000 available) MUST FAIL
    const overShares = SplitwiseCalculationEngine.computeParticipantShares(900000, 'EQUAL', [
      { personId: 'me', shareInput: 1 },
      { personId: rahul.id, shareInput: 1 },
      { personId: priya.id, shareInput: 1 },
      { personId: amit.id, shareInput: 1 },
    ]);
    await assert.rejects(
      () =>
        store.addExpense(
          new SplitExpenseModel(
            '',
            group.id,
            'Overdraft Expense',
            'FOOD',
            900000,
            'EQUAL',
            [new SplitPayerEntry(SplitwiseCalculationEngine.POOL_PAYER_ID, 900000)],
            overShares,
            '2026-12-11'
          )
        ),
      /Insufficient Group Pool balance/
    );

    // 4. Edit Resort expense from ₹12,000 -> ₹14,000 (allowed because 8,000 remaining + 12,000 old = 20,000!)
    const resortEditedShares = SplitwiseCalculationEngine.computeParticipantShares(1400000, 'EQUAL', [
      { personId: 'me', shareInput: 1 },
      { personId: rahul.id, shareInput: 1 },
      { personId: priya.id, shareInput: 1 },
      { personId: amit.id, shareInput: 1 },
    ]);
    await store.updateExpense(
      new SplitExpenseModel(
        resortExp.id,
        group.id,
        'Coffee Estate Stay (Upgraded)',
        'STAY',
        1400000,
        'EQUAL',
        [new SplitPayerEntry(SplitwiseCalculationEngine.POOL_PAYER_ID, 1400000)],
        resortEditedShares,
        '2026-12-11'
      )
    );
    ledger = (await store.getGroupLedger(group.id))!;
    assert.equal(ledger.poolSummary.remainingMinor, 600000); // ₹6,000 left

    // 5. Deleting a ₹5,000 contribution when ₹6,000 remains succeeds? Wait: let's test when ₹6,000 remains vs ₹2,000 remains!
    // First spend ₹4,000 from Pool + ₹2,000 from Rahul (Hybrid ₹6,000 dinner, equal ₹1,500 each) -> ₹2,000 left in Pool!
    const dinnerShares = SplitwiseCalculationEngine.computeParticipantShares(600000, 'EQUAL', [
      { personId: 'me', shareInput: 1 },
      { personId: rahul.id, shareInput: 1 },
      { personId: priya.id, shareInput: 1 },
      { personId: amit.id, shareInput: 1 },
    ]);
    await store.addExpense(
      new SplitExpenseModel(
        '',
        group.id,
        'Farewell Dinner',
        'FOOD',
        600000,
        'EQUAL',
        [
          new SplitPayerEntry(SplitwiseCalculationEngine.POOL_PAYER_ID, 400000),
          new SplitPayerEntry(rahul.id, 200000),
        ],
        dinnerShares,
        '2026-12-12'
      )
    );

    ledger = (await store.getGroupLedger(group.id))!;
    assert.equal(ledger.poolSummary.remainingMinor, 200000); // ₹2,000 left in Pool
    assert.equal(ledger.totalSpentMinor, 2000000); // ₹14,000 + ₹6,000 = ₹20,000

    // 6. Overdraft Guard: Deleting any ₹5,000 contribution when only ₹2,000 remains MUST FAIL!
    await assert.rejects(
      () => store.deletePoolTransaction(bulkTxs[0].id),
      /Cannot delete this pool contribution/
    );

    // 7. Member Removal Guard: Cannot remove Rahul or delete Priya while referenced in pool history
    await assert.rejects(() => store.removeMemberFromGroup(group.id, rahul.id));
    await assert.rejects(() => store.deletePerson(priya.id));

    // 8. Check exact balances before auto-distribute:
    // Total spend = 20,000 (₹5,000 share each).
    // Everyone put ₹5,000 in pool. Rahul ALSO paid ₹2,000 personally.
    // Pool remaining = ₹2,000 held by 'me'.
    // Therefore:
    //   me:    contrib 5000 - share 5000 - held 2000 = -2000
    //   rahul: contrib 5000 + paid 2000 - share 5000 = +2000
    //   priya: contrib 5000 - share 5000 = 0
    //   amit:  contrib 5000 - share 5000 = 0
    assert.equal(ledger.memberSummaries.find((m) => m.personId === 'me')?.netBalanceMinor, -200000);
    assert.equal(ledger.memberSummaries.find((m) => m.personId === rahul.id)?.netBalanceMinor, 200000);
    assert.equal(ledger.memberSummaries.find((m) => m.personId === priya.id)?.netBalanceMinor, 0);
    assert.equal(ledger.memberSummaries.find((m) => m.personId === amit.id)?.netBalanceMinor, 0);

    // 9. Auto-Distribute remaining ₹2,000 pool -> gives ₹2,000 directly to Rahul -> ENTIRE GROUP IS 100% SETTLED!
    const distRefunds = await store.distributeRemainingPool({
      groupId: group.id,
      method: 'UPI',
      date: '2026-12-13',
      notes: 'Trip pool closeout',
    });
    assert.equal(distRefunds.length, 1);
    assert.equal(distRefunds[0].personId, rahul.id);
    assert.equal(distRefunds[0].amountMinor, 200000);

    ledger = (await store.getGroupLedger(group.id))!;
    assert.equal(ledger.poolSummary.remainingMinor, 0);
    assert.equal(ledger.isAllSettled, true);
    assert.equal(ledger.outstandingMinor, 0);

    // 10. Verify Encrypted Vault Persistence & Version 2 Export/Import Round-Trip
    const exportedV2 = store.exportSplitwiseJson();
    const parsedV2 = JSON.parse(exportedV2);
    assert.equal(parsedV2.version, 2);
    assert.equal(parsedV2.poolTransactions.length, 5); // 4 contributions + 1 closeout refund

    // Simulate app cold-restart reading encrypted vault from disk
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { SplitwiseStoreService } = require('../src/services/SplitwiseStoreService');
    (SplitwiseStoreService as unknown as { instance?: SplitwiseStoreServiceType }).instance = undefined;
    const reloadedStore = SplitwiseStoreService.getInstance() as SplitwiseStoreServiceType;
    const reloadedLedger = (await reloadedStore.getGroupLedger(group.id))!;
    assert.equal(reloadedLedger.totalSpentMinor, 2000000);
    assert.equal(reloadedLedger.poolSummary.totalCollectedMinor, 2000000);
    assert.equal(reloadedLedger.poolSummary.totalSpentFromPoolMinor, 1800000);
    assert.equal(reloadedLedger.poolSummary.totalRefundedMinor, 200000);
    assert.equal(reloadedLedger.poolSummary.remainingMinor, 0);
    assert.equal(reloadedLedger.isAllSettled, true);
  });

  it('maintains 100% backward compatibility when importing legacy Version 1 vault JSON without poolTransactions', async () => {
    const store = ExpoNativeMockRegistry.getFreshStore();
    const legacyV1Json = JSON.stringify({
      version: 1,
      people: [
        { id: 'me', name: 'Kavish', avatarEmoji: '🧔🏽', isCurrentUser: true, createdAt: '2026-01-01T00:00:00.000Z' },
        { id: 'p1', name: 'Sam', avatarEmoji: '🙂', isCurrentUser: false, createdAt: '2026-01-01T00:00:00.000Z' },
      ],
      groups: [
        {
          id: 'g-legacy',
          name: 'Old Group',
          type: 'DAILY',
          emoji: '🛒',
          memberIds: ['me', 'p1'],
          simplifyDebts: true,
          isArchived: false,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      expenses: [],
      settlements: [],
    });

    await store.importSplitwiseJson(legacyV1Json, true);
    const groups = await store.getGroups();
    assert.equal(groups.length, 1);
    assert.equal(groups[0].poolCustodianId, 'me');
    const poolTxs = await store.getPoolTransactions();
    assert.equal(poolTxs.length, 0);
    const ledger = (await store.getGroupLedger('g-legacy'))!;
    assert.equal(ledger.poolSummary.remainingMinor, 0);
    assert.equal(ledger.isAllSettled, true);
  });

  it('supports custodian handoff via setGroupPoolCustodian and rejects non-member or reserved POOL ID custodian', async () => {
    const store = ExpoNativeMockRegistry.getFreshStore();
    const rahul = await store.addPerson('Rahul', '👨🏽');
    const group = await store.createGroup({
      name: 'Custodian Test',
      type: 'TRIP',
      memberIds: ['me', rahul.id],
    });

    await store.addPoolContribution({
      groupId: group.id,
      personId: 'me',
      amountMinor: 300000,
    });
    await store.addPoolContribution({
      groupId: group.id,
      personId: rahul.id,
      amountMinor: 300000,
    });

    await assert.rejects(() =>
      store.setGroupPoolCustodian(group.id, SplitwiseCalculationEngine.POOL_PAYER_ID)
    );
    await assert.rejects(() => store.setGroupPoolCustodian(group.id, 'non-member'));

    // Before handoff: 'me' holds ₹6,000 -> me net = -3000, rahul net = +3000
    let ledger = (await store.getGroupLedger(group.id))!;
    assert.equal(ledger.memberSummaries.find((m) => m.personId === 'me')?.netBalanceMinor, -300000);
    assert.equal(ledger.memberSummaries.find((m) => m.personId === rahul.id)?.netBalanceMinor, 300000);

    // Hand off pool custody to Rahul -> Rahul now holds ₹6,000 -> rahul net = -3000, me net = +3000
    await store.setGroupPoolCustodian(group.id, rahul.id);
    ledger = (await store.getGroupLedger(group.id))!;
    assert.equal(ledger.poolSummary.custodianId, rahul.id);
    assert.equal(ledger.memberSummaries.find((m) => m.personId === 'me')?.netBalanceMinor, 300000);
    assert.equal(ledger.memberSummaries.find((m) => m.personId === rahul.id)?.netBalanceMinor, -300000);
  });
});
