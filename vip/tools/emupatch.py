import sys
for p in [sys.argv[1] + '/index.html', sys.argv[1] + '/en.html']:
  s = open(p).read()
  a = '      FB = { auth: auth.getAuth(a), db, A: auth, F: fs, app: a };'
  assert s.count(a) == 1
  s = s.replace(a, a + '\n      if (/[?&]emu\\b/.test(location.search)) { auth.connectAuthEmulator(FB.auth, "http://127.0.0.1:9099", { disableWarnings: true }); fs.connectFirestoreEmulator(FB.db, "127.0.0.1", 8089); }')
  open(p, 'w').write(s)
print('patched')
