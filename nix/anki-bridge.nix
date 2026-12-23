{ anki, writeShellScriptBin }:

let
  python = anki.python.withPackages (ps: with ps; [
    beautifulsoup4 decorator distro markdown orjson protobuf requests typing-extensions
  ]);
in
(writeShellScriptBin "anki-bridge" ''
  export PYTHONPATH=${anki.lib}/${anki.python.sitePackages}
  exec ${python}/bin/python ${../anki/bridge.py}
'').overrideAttrs { passthru = { inherit python; }; }
