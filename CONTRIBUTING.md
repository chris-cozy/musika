# Contributing to Musika

## Report a bug

Search [existing issues](https://github.com/chris-cozy/musika/issues) first. If you can reproduce the problem, [open an issue](https://github.com/chris-cozy/musika/issues/new) with the Musika version, OS, steps, expected result and actual result. For playback issues include the audio format and whether the stream was transcoded.

Remove private server addresses, account names, API keys, tokens, credentials and personal library details from logs and screenshots. Use the fictional preview library for UI examples. Keep security-sensitive details out of public issues.

## Submit a change

1. Fork the project, create a branch from `main` and follow the [development guide](docs/development.md).
2. Keep each pull request focused. Match existing TypeScript, Rust and CSS conventions. Add a regression test for a bug fix when practical.
3. Run the checks below. State which platforms and scenarios you verified. For interface changes, include a screenshot at a normal desktop size and check the 780 × 540 layout.
4. Open a pull request against `main` describing the change and how to test it.

```sh
npm run verify
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

Use simulated server responses and silent or nonmusical audio fixtures for tests. Keep credentials, build output and installers out of commits. Leave version updates and release tags to the release maintainer.

Contributions to Musika are under [GPLv3 only](LICENSE). For contributed assets, include the source, author and license in [ARTWORK.md](ARTWORK.md).
