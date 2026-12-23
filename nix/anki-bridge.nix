{ anki, runCommand, writeShellScriptBin }:

let
  # Only the library: anki.lib also holds the desktop app, which needs all of Qt.
  pylib = runCommand "anki-pylib-${anki.version}" { } ''
    mkdir $out
    cp -r ${anki.lib}/${anki.python.sitePackages}/anki $out/
  '';
  python = anki.python.withPackages (ps: with ps; [
    beautifulsoup4 decorator distro markdown orjson protobuf requests typing-extensions
  ]);
in
(writeShellScriptBin "anki-bridge" ''
  export PYTHONPATH=${pylib}
  exec ${python}/bin/python ${../anki/bridge.py}
'').overrideAttrs { passthru = { inherit python; }; }
