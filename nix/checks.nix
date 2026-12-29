# `npm test` with nothing skipped, and the type check. Run with `nix flake check -L`.
{ lib, japanese-trainer, trainer-cards, anki-sync-server }:

japanese-trainer.overrideAttrs (old: {
  pname = "japanese-trainer-tests";
  src = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions [
      ../index.html ../package.json ../package-lock.json ../public ../server ../src ../offline ../scripts ../cards/fixtures
      ../svelte.config.js ../tsconfig.json ../tsconfig.app.json ../tsconfig.node.json ../vite.config.ts ../vitest.config.ts
    ];
  };
  # Without these two the tests that need them are skipped.
  CARDS_BIN = lib.getExe trainer-cards;
  ANKI_SYNC_SERVER = lib.getExe anki-sync-server;
  # Makes Vitest refuse a forgotten `.only`.
  CI = "1";
  buildPhase = ''
    runHook preBuild
    export HOME=$TMPDIR
    npm run check
    npm test
    runHook postBuild
  '';
  installPhase = "touch $out";
  dontFixup = true;
})
