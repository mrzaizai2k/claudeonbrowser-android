// Checks the login patches in assets/earlyRequests-*.js and runs the
// two patched gates with a fake feature-flag reader.
// Usage: node sim-auth-patch.js BUILD_DIR
const fs = require("fs");
const D = process.argv[2];
const ok = (c, s) => console.log((c ? "PASS " : "FAIL ") + s);
const file = fs.readdirSync(D + "/assets").find((f) => /^earlyRequests-.*\.js$/.test(f));
const s = fs.readFileSync(D + "/assets/" + file, "utf8");
const count = (x) => s.split(x).length - 1;

const silent = s.match(/([\w$]+)=\(\)=>!globalThis\.__vivaldiAndroid&&([\w$]+)\("cic_ext_silent_reauth",!0\)/g) ?? [];
ok(silent.length === 1 && count('"cic_ext_silent_reauth"') === 1, "silent sign-in gate patched exactly once");
const flagVar = s.match(/([\w$]+)="cic_ext_disk_refresh_token"/)[1];
const disk = s.match(new RegExp('([\\w$]+)=async\\(\\)=>\\{if\\(globalThis\\.__vivaldiAndroid\\)return!0;await ([\\w$]+)\\(\\)\\.catch\\(\\(\\)=>\\{\\}\\);const e=([\\w$]+)\\(' + flagVar.replace(/\$/g, "\\$") + ',void 0\\);return"boolean"==typeof e\\?e:void 0\\}', "g")) ?? [];
ok(disk.length === 1 && count("if(globalThis.__vivaldiAndroid)return!0;") === 1, "disk refresh token gate patched exactly once");

// Run the two gates as they appear in the bundle.
function gates(android, flags) {
  const g = { __vivaldiAndroid: android };
  const run = new Function("globalThis", "Gt", "Yt", flagVar,
    `const No=${silent[0].replace(/^[\w$]+=/, "").replace(/&&[\w$]+\(/, "&&Gt(")};const Co=${disk[0].replace(/^[\w$]+=/, "").replace(/await [\w$]+\(\)/, "await Yt()").replace(/const e=[\w$]+\(/, "const e=Gt(")};return {No,Co};`);
  return run(g, (k, d) => (k in flags ? flags[k] : d), async () => {}, "cic_ext_disk_refresh_token");
}
(async () => {
  let g = gates(true, {});
  ok(g.No() === false, "Android: silent sign-in off, so Do() returns at once instead of waiting 35 s");
  ok((await g.Co()) === true, "Android: disk copy of the refresh token on");
  g = gates(false, {});
  ok(g.No() === true && (await g.Co()) === undefined, "desktop: flags read as before (defaults: silent on, disk unset)");
  g = gates(false, { cic_ext_silent_reauth: false, cic_ext_disk_refresh_token: true });
  ok(g.No() === false && (await g.Co()) === true, "desktop: server flags still respected");
})();
