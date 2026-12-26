{ lib, buildNpmPackage, importNpmLock, nodejs_24, makeWrapper, trainer-cards }:

buildNpmPackage {
  pname = "japanese-trainer";
  version = "0.1.0";
  src = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions [
      ../index.html ../package.json ../package-lock.json ../public ../server ../src ../offline
      ../svelte.config.js ../tsconfig.json ../tsconfig.app.json ../tsconfig.node.json ../vite.config.ts
    ];
  };

  nodejs = nodejs_24;
  npmDeps = importNpmLock { npmRoot = ../.; };
  npmConfigHook = importNpmLock.npmConfigHook;
  nativeBuildInputs = [ makeWrapper ];

  # Node runs the server's TypeScript as is. Its only dependency is the kuromoji tokenizer, so what
  # building the web app takes stays out.
  installPhase = ''
    runHook preInstall
    npm prune --omit=dev --no-save
    rm -r node_modules/kuromoji/test
    find node_modules -type d -empty -delete
    mkdir -p $out/share/japanese-trainer $out/bin
    cp -r dist server package.json node_modules $out/share/japanese-trainer/
    rm $out/share/japanese-trainer/server/{*.test,testing}.ts
    makeWrapper ${lib.getExe nodejs_24} $out/bin/japanese-trainer \
      --add-flags $out/share/japanese-trainer/server/index.ts \
      --set-default CARDS_BIN ${lib.getExe trainer-cards}
    runHook postInstall
  '';

  meta = {
    mainProgram = "japanese-trainer";
    license = lib.licenses.agpl3Plus;
  };
}
