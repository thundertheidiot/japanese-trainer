{
  description = "Japanese practice, built around your own Anki cards";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs = { self, nixpkgs }:
    let
      forAll = f: nixpkgs.lib.genAttrs [ "x86_64-linux" "aarch64-linux" ] (system: f nixpkgs.legacyPackages.${system});
    in
    {
      packages = forAll (pkgs: {
        default = pkgs.callPackage ./nix/package.nix { };
        anki-bridge = pkgs.callPackage ./nix/anki-bridge.nix { };
      });
      nixosModules.default = import ./nix/module.nix self;
      checks = forAll (pkgs: { vm = import ./nix/test.nix { inherit self pkgs; }; });
    };
}
