#!/usr/bin/env bash
# Generates the Dart API client (dio + json_serializable) from openapi.json into build/dart-client. Requires Docker.
#
# DART_OUT=<dir> also copies the package there, replacing its contents except pubspec.lock, and runs
# `dart pub get` and build_runner when `dart` is on PATH (the .g.dart files are part of the package).
# For the Flutter app: DART_OUT=../companion/packages/inkmind_api pnpm client:dart
set -euo pipefail
cd "$(dirname "$0")/.."

rm -rf build/dart-client
mkdir -p build

# The generator turns a few constructs of openapi.json into code that does not compile; see the script for which.
node scripts/prepare-dart-spec.mjs

# - --skip-validate-spec: the Zod records in openapi.json carry constructs newer than the declared 3.0.0.
# - enumUnknownDefaultCase: an enum value a newer server adds decodes as `unknownDefaultOpenApi` instead of throwing.
# - the sdk line: the generated code uses null-aware map elements (`?value`), which need Dart 3.8.
docker run --rm -u "$(id -u):$(id -g)" -v "$PWD:/local" openapitools/openapi-generator-cli:v7.12.0 generate \
  -i /local/build/openapi-dart.json \
  -g dart-dio \
  -o /local/build/dart-client \
  --skip-validate-spec \
  --global-property=apiTests=false,modelTests=false,apiDocs=false,modelDocs=false \
  --additional-properties="pubName=inkmind_api,serializationLibrary=json_serializable,enumUnknownDefaultCase=true"
sed -i "s/^  sdk: .*/  sdk: '^3.14.0'/" build/dart-client/pubspec.yaml

echo "Dart client written to build/dart-client"

if [[ -n "${DART_OUT:-}" ]]; then
  mkdir -p "$DART_OUT"
  find "$DART_OUT" -mindepth 1 -maxdepth 1 ! -name pubspec.lock -exec rm -rf {} +
  cp -r build/dart-client/. "$DART_OUT/"
  echo "Copied to $DART_OUT"
  if command -v dart >/dev/null; then
    (cd "$DART_OUT" && dart pub get && dart run build_runner build --delete-conflicting-outputs)
  else
    echo "dart is not on PATH: run 'dart pub get && dart run build_runner build --delete-conflicting-outputs' in $DART_OUT"
  fi
fi
