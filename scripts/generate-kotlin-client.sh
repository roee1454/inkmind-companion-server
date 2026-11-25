#!/usr/bin/env bash
# Generates the Kotlin Multiplatform API client (Ktor + kotlinx.serialization) from openapi.json
# into build/kotlin-client. Requires Docker. Override the package with KOTLIN_PACKAGE.
#
# KOTLIN_OUT=<dir> also copies the generated package (src/commonMain/kotlin/<package path>) into
# <dir>/<package path>, replacing only that folder: point it at the source root of the app's :api module.
set -euo pipefail
cd "$(dirname "$0")/.."

package="${KOTLIN_PACKAGE:-com.example.inkmindcompanion.api}"
rm -rf build/kotlin-client
mkdir -p build

# Flags, each one needed for the output to compile with Kotlin 2.4 (checked in a scratch project):
# - no `serializationLibrary`: `library=multiplatform` already adds @Serializable, and setting both writes it
#   twice, which Kotlin rejects.
# - --skip-validate-spec: the Zod records in openapi.json carry `propertyNames`, newer than the declared 3.0.0.
# - AnyType=JsonElement: free-form JSON fields (health answers, MCP args) have no serializer as `Any`.
# - -t scripts/kotlin-templates: the stock multiplatform enums throw on a value the app has never seen (a newer
#   server adds one); the two templates there decode it as UNKNOWN_DEFAULT_OPEN_API instead.
docker run --rm -u "$(id -u):$(id -g)" -v "$PWD:/local" openapitools/openapi-generator-cli:v7.12.0 generate \
  -i /local/openapi.json \
  -g kotlin \
  -o /local/build/kotlin-client \
  -t /local/scripts/kotlin-templates \
  --skip-validate-spec \
  --type-mappings=AnyType=JsonElement \
  --import-mappings=JsonElement=kotlinx.serialization.json.JsonElement \
  --additional-properties="library=multiplatform,dateLibrary=kotlinx-datetime,packageName=${package},enumPropertyNaming=UPPERCASE,enumUnknownDefaultCase=true"

echo "Kotlin client written to build/kotlin-client"

if [[ -n "${KOTLIN_OUT:-}" ]]; then
  package_path="${package//./\/}"
  mkdir -p "$KOTLIN_OUT"
  rm -rf "${KOTLIN_OUT:?}/${package_path}"
  mkdir -p "$KOTLIN_OUT/${package_path%/*}"
  cp -r "build/kotlin-client/src/commonMain/kotlin/${package_path}" "$KOTLIN_OUT/${package_path}"
  echo "Copied to $KOTLIN_OUT/${package_path}"
fi
