{ lib, buildNpmPackage, importNpmLock, nodejs_24, makeWrapper }:

buildNpmPackage {
  pname = "japanese-trainer";
  version = "0.1.0";
  src = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions [
      ../index.html ../package.json ../package-lock.json ../public ../server ../src
      ../svelte.config.js ../tsconfig.json ../tsconfig.app.json ../tsconfig.node.json ../vite.config.ts
    ];
  };

  nodejs = nodejs_24;
  npmDeps = importNpmLock { npmRoot = ../.; };
  npmConfigHook = importNpmLock.npmConfigHook;
  nativeBuildInputs = [ makeWrapper ];

  # The server has no runtime dependencies; Node runs its TypeScript as is.
  installPhase = ''
    runHook preInstall
    mkdir -p $out/share/japanese-trainer $out/bin
    cp -r dist server package.json $out/share/japanese-trainer/
    rm $out/share/japanese-trainer/server/*.test.ts
    makeWrapper ${lib.getExe nodejs_24} $out/bin/japanese-trainer \
      --add-flags $out/share/japanese-trainer/server/index.ts
    runHook postInstall
  '';

  meta = {
    mainProgram = "japanese-trainer";
    license = lib.licenses.agpl3Plus;
  };
}
