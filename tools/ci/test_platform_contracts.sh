#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

# These harnesses compile the production Platform sources with the real scripting
# symbols. Unity and WeChatWASM are replaced only by compile-time test doubles.
dotnet run --project "$ROOT/tools/ci/platform-contract/Starbase.Platform.EditorSmoke.csproj"
dotnet run --project "$ROOT/tools/ci/platform-contract/Starbase.Platform.WeChatSmoke.csproj"
dotnet run --project "$ROOT/tools/ci/platform-contract/Starbase.Platform.AssetSmoke.csproj"
