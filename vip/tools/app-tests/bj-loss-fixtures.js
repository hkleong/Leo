// Run from the repository root after installing vip/functions dependencies:
// firebase emulators:exec --only firestore --project demo-leo-bj --config vip/tools/app-tests/bj-emulator.firebase.json "node --test vip/tools/app-tests/bj-loss-fixtures.js"
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { test } = require('node:test');

const PROJECT = 'demo-leo-bj';
assert.equal(process.env.GCLOUD_PROJECT, PROJECT, 'Use the dedicated demo Firebase project');
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8089', 'Run with the local Firestore emulator');

const functionsRequire = createRequire(require.resolve('../../functions/package.json'));
const { initializeApp, deleteApp } = functionsRequire('firebase-admin/app');
const { getFirestore } = functionsRequire('firebase-admin/firestore');
const makeBj = require('../../functions/bj');

// Deal order is player, dealer up, player, dealer hole, and the optional hit or double.
const rounds = [
  { name: '17 点停牌，庄家 20 点', ranks: ['10', '10', '7', 'Q'], actions: ['stand'], totals: [17], dealer: 20, loss: 5 },
  { name: '补牌跳过 18 点，补到 17 点停牌', ranks: ['5', '9', '6', 'K', '7', '6'], actions: ['hit', 'stand'], totals: [11, 17], dealer: 19, loss: 5 },
  { name: '16 点补牌跳过 21 点，爆到 26 点', ranks: ['10', '8', '6', '9', '5', 'Q'], actions: ['hit'], totals: [16, 26], dealer: 17, loss: 5 },
  { name: '13 点加倍跳过 20 点，爆到 23 点', ranks: ['8', '8', '5', '9', '7', 'K'], actions: ['double'], totals: [13, 23], dealer: 17, loss: 10 },
];

function points(cards) {
  let total = 0;
  let aces = 0;
  for (const { r } of cards) {
    if (r === 'A') aces++;
    total += r === 'A' ? 11 : Number(r) || 10;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return total;
}

test('four scripted blackjack losses settle with virtual chips', async (t) => {
  const app = initializeApp({ projectId: PROJECT });
  t.after(() => deleteApp(app));
  const db = getFirestore(app);
  const uid = 'bj-fixture-player';
  const table = '1';
  const seat = 1;
  const account = db.doc('users/' + uid);
  const tableDoc = db.doc('bjTables/' + table);
  const shoeDoc = db.doc('bjPriv/' + table);
  const bjAct = makeBj(db);
  const act = async (action, extra) => {
    await bjAct({ auth: { uid }, data: { table, action, ...extra } });
    return (await tableDoc.get()).data();
  };

  let balance = 100;
  await account.set({ name: 'BJ Fixture Player', chips: balance, nn: 0 });
  await tableDoc.delete();
  // Resume a six-round cycle after two rounds with zero losses so these four all have loss targets.
  await shoeDoc.set({ rig: { [uid]: { n: 2, l: 0 } } });
  await act('sit', { seat });

  async function deal(ranks) {
    const suits = ['♠', '♥', '♦', '♣'];
    const shoe = ranks.map((r, i) => ({ r, s: suits[i % suits.length] })).reverse();
    await shoeDoc.update({ shoe, cut: 0 });
    await act('bet', { seat, amount: 5 });
    await tableDoc.update({ deadline: 1 });
    return act('tick');
  }

  for (const [index, round] of rounds.entries()) {
    let state = await deal(round.ranks);
    assert.equal(state.phase, 'play', round.name);
    const observed = [points(state.seats[seat].hands[0].c)];

    for (const action of round.actions) {
      state = await act(action);
      if (action !== 'stand') observed.push(points(state.seats[seat].hands[0].c));
    }

    assert.deepEqual(observed, round.totals, round.name);
    const finalTotal = observed.at(-1);
    assert.equal(state.phase, 'done', round.name);
    assert.equal(state.dealer.t, round.dealer, round.name);
    assert.equal(state.seats[seat].hands[0].st, finalTotal > 21 ? 'bust' : 'stand', round.name);
    assert.equal(state.seats[seat].res, -round.loss, round.name);
    balance -= round.loss;
    assert.equal((await account.get()).get('chips'), balance, round.name);
    assert.deepEqual((await shoeDoc.get()).get('rig')[uid], { n: index + 3, l: index + 1 });
    t.diagnostic(`${round.name}，结算 -${round.loss} 虚拟筹码`);

    await tableDoc.update({ deadline: 1 });
    await act('tick');
  }

  await shoeDoc.update({ rig: { [uid]: { n: 2, l: 0 } } });
  const splitStart = await deal(['8', '10', '8', 'Q', 'Q', '9', '7']);
  assert.equal(points(splitStart.seats[seat].hands[0].c), 16);
  const split = await act('split');
  assert.deepEqual(split.seats[seat].hands.map((h) => points(h.c)), [17, 15]);
  await act('stand');
  const settled = await act('stand');
  assert.equal(settled.seats[seat].res, -10);
  t.diagnostic('分牌跳过 18 点，两手分别为 17 点和 15 点');

  await tableDoc.update({ deadline: 1 });
  await act('tick');
  const opening = await deal(['10', '5', '9', '6', '4', '2', '3', '7', '8']);
  assert.ok(points(opening.seats[seat].hands[0].c) <= 17, 'Re-deal a 19-point opening');
  t.diagnostic('起手牌从 19 点重新发到 17 点或以下');
});
