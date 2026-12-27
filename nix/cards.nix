{ lib, rustPlatform, fetchFromGitHub, pkg-config, protobuf, zstd }:

let
  version = "26.11";
  # Also here, as its crates read files from beside them, which vendoring leaves behind.
  anki = fetchFromGitHub {
    owner = "ankitects";
    repo = "anki";
    tag = version;
    hash = "sha256-/nrmg2OnK1s8mfgACNya6gLstO3uzvS0N54bX2abcJQ=";
    fetchSubmodules = true;
  };
in
assert lib.assertMsg (lib.hasInfix "tag = \"${version}\"" (builtins.readFile ../cards/Cargo.toml)) "nix/cards.nix and cards/Cargo.toml must name the same Anki";
rustPlatform.buildRustPackage {
  pname = "trainer-cards";
  version = "0.1.0";
  src = lib.fileset.toSource {
    root = ../cards;
    fileset = lib.fileset.unions [ ../cards/Cargo.toml ../cards/Cargo.lock ../cards/src ];
  };
  cargoLock = {
    lockFile = ../cards/Cargo.lock;
    # Of the whole repository, so one for all of its crates.
    outputHashes = {
      "anki-0.0.0" = "sha256-/nrmg2OnK1s8mfgACNya6gLstO3uzvS0N54bX2abcJQ=";
      "percent-encoding-iri-2.2.0" = "sha256-kCBeS1PNExyJd4jWfDfctxq6iTdAq69jtxFQgCCQ8kQ=";
    };
  };
  nativeBuildInputs = [ pkg-config protobuf ];
  buildInputs = [ zstd ];
  # Crates are vendored one level below the build directory.
  preBuild = ''
    # Anki brings the SQLite it was tested with.
    unset LIBSQLITE3_SYS_USE_PKG_CONFIG
    # See .cargo/config.toml.
    export DESCRIPTORS_BIN="$NIX_BUILD_TOP/anki_descriptors.bin"
    ln -s ${anki}/proto ${anki}/ftl "$NIX_BUILD_TOP/"
    ln -s ${anki}/.version "$NIX_BUILD_TOP/cargo-vendor-dir/"
  '';
  # server/cards.test.ts tests it, through the server.
  doCheck = false;
  meta = {
    mainProgram = "trainer-cards";
    license = lib.licenses.agpl3Plus;
  };
}
