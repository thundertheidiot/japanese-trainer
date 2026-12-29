{
  description = "Japanese practice, built around your own cards";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs = { self, nixpkgs }:
    let
      forAll = f: nixpkgs.lib.genAttrs [ "x86_64-linux" "aarch64-linux" ] (system: f nixpkgs.legacyPackages.${system});
    in
    {
      packages = forAll (pkgs: {
        default = pkgs.callPackage ./nix/package.nix { trainer-cards = pkgs.callPackage ./nix/cards.nix { }; };
        cards = pkgs.callPackage ./nix/cards.nix { };
      });
      # `nix develop`: Node and npm, in the version the server runs on, and what building cards/ takes.
      devShells = forAll (pkgs: {
        default = pkgs.mkShell {
          packages = [ pkgs.nodejs_24 pkgs.cargo pkgs.rustc pkgs.clippy pkgs.rustfmt pkgs.protobuf ];
        };
      });
      nixosModules.default = import ./nix/module.nix self;
      checks = forAll (pkgs:
        let packages = self.packages.${pkgs.stdenv.hostPlatform.system};
        in {
          tests = pkgs.callPackage ./nix/checks.nix { japanese-trainer = packages.default; trainer-cards = packages.cards; };
          vm = import ./nix/test.nix { inherit self pkgs; };
        });
    };
}
