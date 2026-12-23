window.PV96_CONFIG={
  // Public OAuth web client ID only. Never put a client secret or private core key here.
  googleClientId:'175294946957-mc12cs95pcm1vm4cjl2li9gi9a0nvrmv.apps.googleusercontent.com',
  // Quantum rollout flags (2026-12-23): readers accept v3/hybrid now;
  // writers stay on v2 until every device is updated. Flip only then.
  pv96WriteVersion:2,
  hybridApproval:false,
  hybridRecovery:false,
  // MSR 4096 fresh approval. Off until the owner connects their 96
  // account in Security; then sensitive actions fail closed without it.
  msr96ApiBase:'https://msr4096.com',
  msr96Approval:false
};
