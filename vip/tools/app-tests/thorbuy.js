const FS = 'http://127.0.0.1:8089/v1/projects/imperialclub-53433/databases/(default)/documents';
const owner = { 'content-type': 'application/json', authorization: 'Bearer owner' };
const FN = 'http://127.0.0.1:5001/imperialclub-53433/asia-southeast1/thorSpin';
async function account(tag, chips) {
  const r = await (await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: tag + Date.now() + '@t.com', password: 'abcdef', returnSecureToken: true }) })).json();
  await fetch(FS + '/users/' + r.localId, { method: 'PATCH', headers: owner, body: JSON.stringify({ fields: { chips: { integerValue: String(chips) }, nn: { integerValue: '0' }, name: { stringValue: tag } } }) });
  return r;
}
const get = async (uid, f) => { const j = await (await fetch(FS + '/users/' + uid, { headers: owner })).json(); const v = j.fields[f]; return +(v.integerValue ?? v.doubleValue ?? 0); };
(async () => {
  await fetch(FS + '/vipday/' + Math.floor((Date.now() + 28800000) / 86400000), { method: 'DELETE', headers: owner });
  for (const N of [10, 20, 50]) {
    const start = 10000, a = await account('buy' + N, start);
    let cost = 0, win = 0, best = 0, lose = 0, spins = 0; const wins = [];
    for (let i = 0; i < N; i++) {
      const res = await (await fetch(FN, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + a.idToken }, body: JSON.stringify({ data: { machine: '1', bet: 1, mode: 'buy' } }) })).json();
      if (!res.result) { console.log('error', JSON.stringify(res)); break; }
      cost += res.result.cost; win += res.result.total; spins += res.result.free; wins.push(res.result.total);
      if (res.result.total > best) best = res.result.total; if (res.result.total < res.result.cost) lose++;
    }
    const bal = await get(a.localId, 'chips');
    wins.sort((x, y) => x - y);
    console.log(JSON.stringify({ N, cost: +cost.toFixed(2), win: +win.toFixed(2), net: +(win - cost).toFixed(2), rtp: +(win / cost * 100).toFixed(1), best, median: wins[Math.floor(N / 2)], worst: wins[0], losingBuys: lose, avgFreeSpins: +(spins / N).toFixed(1), balance: bal, balanceCheck: +(start + win - cost).toFixed(2) }));
    await fetch(FS + '/vipday/' + Math.floor((Date.now() + 28800000) / 86400000), { method: 'DELETE', headers: owner });
  }
})();
