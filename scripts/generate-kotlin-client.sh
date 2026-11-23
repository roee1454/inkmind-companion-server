#!/usr/bin/env bash
# Generates the Kotlin Multiplatform API client (Ktor + kotlinx.serialization) from openapi.json
# into build/kotlin-client. Nothing is written into the Companion project: copy or wire the output
# where you want it. Requires Docker. Override the package with KOTLIN_PACKAGE.
set -euo pipefail
cd "$(dirname "$0")/.."

package="${KOTLIN_PACKAGE:-com.example.inkmindcompanion.api}"
rm -rf build/kotlin-client
mkdir -p build

docker run --rm -u "$(id -u):$(id -g)" -v "$PWD:/local" openapitools/openapi-generator-cli:v7.12.0 generate \
  -i /local/openapi.json \
  -g kotlin \
  -o /local/build/kotlin-client \
  --additional-properties="library=multiplatform,dateLibrary=kotlinx-datetime,serializationLibrary=kotlinx_serialization,packageName=${package},enumPropertyNaming=UPPERCASE"

echo "Kotlin client written to build/kotlin-client"
