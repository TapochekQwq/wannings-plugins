# wanning's Valenced Plugins

Plugins for [Valenced](https://github.com/Valenced/valenced) by wanning ([@TapochekQwq](https://github.com/TapochekQwq)).
This repository is also a plugin repository: every push to `main` builds new plugin versions and publishes them to a static index.

## Plugins

| Plugin | Version | What it does |
| --- | --- | --- |
| [Rejoin Voice](plugins/rejoin-voice) | 1.2.3 | Puts you back into your voice channel after the app reloads. |
| [Leash Yourself](plugins/leash-yourself) | 1.3.4 | Leash yourself to another user and get pulled into their voice channel. AKA Follow user. Port of the Vencord plugin by Mr_PanoZzz. |
| [Auto Cam Off](plugins/auto-cam-off) | 1.4.2 | Turns your camera off when staff, anyone, or users you pick join your voice channel. Port of the Vencord plugin by Kurtzon. |
| [Anti Move Deco](plugins/anti-move-deco) | 1.2.3 | Puts you back into your voice channel if you get moved or disconnected. Port of the Nightcord plugin. |
| [Voice Isolator](plugins/voice-isolator) | 1.0.2 | Hear chosen people clearly in a noisy voice channel: they get louder, everyone else gets quieter. Port of the Nightcord plugin. |
| [Staff Detector](plugins/staff-detector) | 1.1.2 | Alerts you when server staff join or leave your voice channel. Port of the plugin by irritably and zFrxncesck1. |

## Install

Add this repository in Valenced, then browse and install the plugins from it:

```
https://tapochekqwq.github.io/wannings-plugins/index.json
```

The index appears after the first release run finishes and GitHub Pages is switched on for the `gh-pages` branch (Settings → Pages).

## Layout

```
├── lib/                    # Code shared by the plugins, bundled into each one
├── plugins/
│   ├── rejoin-voice/       # JS-only: manifest.json, tsconfig.json, js/index.ts
│   ├── leash-yourself/     # JS-only: manifest.json, tsconfig.json, js/index.ts
│   ├── auto-cam-off/       # JS-only
│   ├── anti-move-deco/     # JS-only
│   ├── voice-isolator/     # JS-only
│   └── staff-detector/     # JS-only
├── themes/                 # Theme plugins, built and packaged like plugins/
├── repo.config.json        # Repository name, description and channel overrides
└── .github/                # Release, index and validation workflows
```

## Contributors

- [TapochekQwq](https://github.com/TapochekQwq): author
- [Claude](https://www.anthropic.com/claude) (Anthropic): co-author
- Mr_PanoZzz: original author of the Vencord plugin that Leash Yourself ports
- Kurtzon: original author of Auto Cam Off
- Nightcord: original AntiMoveDeco and VoiceIsolator plugins
- irritably and zFrxncesck1: original StaffDetector plugin

## Development

The repository is based on the Valenced plugin repository template. The sections below describe the build and release setup.

## Prerequisites

- **JDK 25 or later** and the **Android SDK**, with `build-tools` and `platform 36`.
  Don't forget to set `sdk.dir` in `local.properties`, or set the `ANDROID_HOME` environment variable.
- **[Bun](https://bun.com/)** or **[Node.js](https://nodejs.org/)**.
- **The Valenced plugin API in your local Maven repository.** Run this in the [`Valenced/valenced`](https://github.com/Valenced/valenced) repository:

  ```sh
  ./gradlew :core:publishToMavenLocal :android:api:publishToMavenLocal
  ```

  The tasks publish `app.valenced:core` and `app.valenced:api`. `gradle/libs.versions.toml` pins the version.

### Fetching packages from GitHub Packages

Valenced API is published to GitHub Packages. To fetch packages from GitHub Packages, you'll need to set up a **personal access token** with `read:packages`.

This template requires you to put the token in your local Gradle properties file (`~/.gradle/gradle.properties`):

```properties
GitHubPackagesUsername=YOUR_GITHUB_USERNAME
GitHubPackagesPassword=YOUR_PERSONAL_ACCESS_TOKEN
```

## Build

Build and package every plugin:

```sh
./gradlew packageAllPlugins
```

The task writes one `build/dist/<id>@<version>.zip` per plugin. Each ZIP holds `manifest.json`, the
dexed JAR of a native plugin, and the JS bundle of a plugin that has one. The version comes from
`manifest.json`, so an artifact always states which version it holds.

Build one plugin, or only one part of it:

```sh
./gradlew packageRejoinVoice              # one plugin -> build/dist/<id>@<version>.zip
./gradlew :plugins:rejoin-voice:dexJar    # native only -> plugins/rejoin-voice/build/outputs/plugin/plugin.jar
bun install                                 # install the dependencies
bun run build                               # every JS bundle -> plugins/<name>/build/js/index.js
bun run build rejoin-voice                # the JS bundle of one plugin
bun run build --plugins-dir themes          # every JS bundle under themes/
```

Gradle derives each package task name from the folder name, example: `plugins/rejoin-voice/` gives `packageRejoinVoice`. Folder names must be unique across `plugins/` and `themes/`.

## Themes

A theme plugin is a normal plugin that lives under `themes/`. It depends on `valenced.api.themes` and
registers its themes in `preInit`:

```ts
/// <reference types="@valenced/themes-api" />

export default plugin({
  preInit({ themes }) {
    themes.registerGroup('my-themes', { name: 'My Themes' })
    themes.registerTheme('my-themes', 'dark', {
      name: 'Dark',
      getColors: () => ({}),
      background: { path: 'assets/background.png' },
    })
  },
})
```

Besides color themes, the API allows registering font packs (`registerFontPack`), icon packs
(`registerIconPack`) and emoji packs (`registerEmojiPack`). The examples in `themes/` show
all available APIs. Asset paths are relative to the plugin folder, and Gradle
packages `assets/` into the ZIP.


## `manifest.json`

```jsonc
{
  "format": 1,                      // manifest format version. Required. Always 1 today.
  "id": "com.example.plugin",       // also the folder name on disk
  "name": "Example Plugin",
  "description": "...",
  "author": "Your Name <643945264868098049> (https://discord.com \"Website\")",  // see `author` below
  "contributors": ["Someone Else <669627189624307712> (mailto:support@discord.com)", "Some Other Person"],  // optional, same format
  "version": "1.0.0",               // the version of this plugin. Required.
  "dependencies": {                 // keyed by plugin id
    "valenced.api": { "version": ">=1" },
    "discord": { "version": "*" }
  },
  "dist": {
    "script": "index.js",           // relative to the plugin folder
    "android": {
      "path": "plugin.jar",         // relative to the plugin folder
      "class": "com.example.plugin.MyPlugin"  // the class that exposes the `plugin {}` val
    }
  }
}
```

### `author` and `contributors`

Both use an NPM-like format. Discord user IDs and links are optional and repeatable:

```
Name <DISCORD_ID_1> <DISCORD_ID_N> (LINK_1) (LINK_N "Optional label")
```

- Put every Discord ID before the first link.
- Links must start with `https://`, `http://` or `mailto:`.
- A plain `Your Name` is still valid.

Valenced shows the author as a button that opens a sheet with everyone's profiles and links. Valenced only shows at most 5 IDs and 5 links per each person.
Supplying contact information is optional. If the string does not follow the format, Valenced shows it as plain text.

### `version`

Valenced uses its own version scheme. A version is one or more integer segments.
One lowercase alphanumeric prerelease label can follow. `1.0.0`, `2026.7` and `1.2.0-beta2` are all valid.

Two rules control the order:

- A short version compares as right-padded. `1.2` equals `1.2.0`.
- A labeled version always sorts before its bare version. `1.2.0-rc` is lower than `1.2.0`.

This scheme looks like SemVer, but it is not SemVer. A CalVer-shaped version works equally well.

### `dependencies`

`dependencies` is a map, and each key is a plugin id:

```jsonc
"dependencies": {
  "com.example.library": { "version": ">=1.0 <2", "optional": false }
}
```

Every field inside the value is optional. `{}` means `{ "version": "*" }`, which accepts any version.
The key itself must still exist. The host never assumes a dependency that you do not declare.

A version range uses explicit bounds only: `<`, `<=`, `=`, `>=` and `>`, separated by spaces.
The range syntax has no `^` and no `~`. The `"*"` wildcard accepts every version.

Ranges are checked at install time, at every boot, and when the user enables the plugin.
Plugins don't load when required dependencies fail or don't satisfy the version requirements.

Dependencies are resolved **by ID** against the repositories that the user enabled.
When a dependency lives in another repository, the user must add that repository before installing the plugin.

The `example-library` and `example-dependent` pair shows this. The dependent declares `"com.example.library": { "version": ">=1" }`.
An install therefore also installs the library. The library always loads and starts first.

If the library is missing or out of range, the dependent never loads.

### Optional dependencies

`"optional": true` marks a dependency that never blocks your plugin.
Your plugin still loads when that dependency is missing, out of range, or broken.

When the dependency is present, it loads before your plugin, and its code are linked and made available to your plugin.

To detect the dependency, probe for one of its classes:

```kotlin
val themesAvailable = runCatching {
    Class.forName("com.example.themes.ThemeApi", false, javaClass.classLoader)
}.isSuccess
```

Keep all code that touches the optional API in a separate adapter class. Reference that class only after the probe succeeds.
A reference to a missing class stays safe until a code path runs it.

In JS, check if your plugin API is decorated:

```ts
start({ themes }) {
    const themesAvailable = !!themes
}
```

### Reserved IDs

Two dependency IDs are reserved.

- **`valenced.api`** resolves to the Valenced release version, which is the plugin API version.
  This dependency is **mandatory**. Constrain it to the API versions you tested, for example `">=1 <2"`.
- **`discord`** resolves to the Discord app version, for example `>=355.0`.

## Native plugins

A native plugin is a **top-level `val`** that you build with the `plugin {}` DSL. You implement no
interface, and you subclass nothing. The host reads the class that `dist.android.class` names, and
takes the first `PluginBuilder` value it exposes. You import and use a Ktor plugin value the same
way.

```kotlin
@file:JvmName("MyPlugin") // makes dist.android.class read as com.example.plugin.MyPlugin

package com.example.plugin

import app.valenced.plugins.plugin
import app.valenced.xposed.api.registerMethod

val myPlugin = plugin {
    start {
        log.i("Loaded ${manifest.id} in ${appInfo.packageName}")
        registerMethod("${manifest.id}.ping") { "pong" }
    }
    stop {
        log.i("Unloaded ${manifest.id}")
    }
}
```

A Kotlin top-level `val` compiles into a file-facade class. `MyPlugin.kt` becomes `MyPluginKt`.
The `@file:JvmName("MyPlugin")` annotation renames that facade. `dist.android.class` can then use the clean name `com.example.plugin.MyPlugin`.

If you omit the annotation, point `dist.android.class` at `...MyPluginKt`.
Declare exactly one `plugin {}` val in the file that the manifest names.

The host provides the Valenced API, the Xposed API, coroutines and the Kotlin standard library. The
build marks them `compileOnly`. The host class loader supplies them at runtime, so the JAR must not
contain them.

> **Note:** `d8` can print a `malformed kotlin.Metadata` warning. This warning is not fatal.
> The SDK metadata library is older than the Kotlin compiler. `d8` still writes a correct DEX, and the DEX loads.
> Only the rewrite of Kotlin reflection metadata stops.

## Distribution

This template is also a **plugin repository**. A repository is a static host that serves `index.json`
describing every published plugin channels, versions, absolute artifact URLs, and SHA-256 digests.

A user can add the repository URL in Valenced. Browsing, dependency resolution and updates all run on the client.

### Channels

A **channel is a named pointer into the published versions of one plugin**. In `index.json` each plugin carries both maps:

```jsonc
"channels": { "latest": "1.2.0", "beta": "1.3.0-beta" },
"versions": { "1.2.0": { /* … */ }, "1.3.0-beta": { /* … */ } }
```

`versions` holds the artifact data. `channels` only states which published version an audience gets.

The client picks a channel at install time, and it follows that pointer for update checks.
A stable user never sees a beta, because the `latest` pointer never points at one.

**Automatic pointers**:

- `latest` is the newest version with **no label**. `1.2.0` qualifies. `1.3.0-beta` never does.
- `beta` is the newest version **overall**. The generator emits it only when it differs from `latest`.
  When your newest release is stable, no `beta` pointer exists.

**Manual overrides**: Use the `channels` key in `repo.config.json`, keyed by plugin ID:

```jsonc
{
    "name": "My Plugin Repository",
    "channels": {
        "com.example.plugin": {
            "latest": "1.1.4", // keep latest on 1.1.4, for example when 1.2.0 shipped broken
            "lts": "1.0.9" // or add a channel of your own
        }
    }
}
```

These rules apply:

- The generator computes `latest` and `beta` first. It then applies your overrides.
- An override must point at a published version of that plugin. Otherwise the generator fails.
- A channel name carries no version semantics. An `lts` version is the same artifact as its plain version.
  You only point at it for longer. To promote `beta` to `latest`, edit the pointer. No rebuilds or republishes.
- **A dependency never references a channel.** A dependency constrains versions only, so a mixed-channel install can resolve.

### The pool

Every published artifact lives in one flat directory on the published branch, next to the index:

```
pool/com.example.plugin@1.0.0.zip
pool/com.example.plugin@1.2.0.zip
pool/palmdevs.silent-typing@1.0.0.zip
index.json
```

The branch is `gh-pages` by default. To use a different one, set the `POOL_BRANCH` repository
variable under Settings, Secrets and variables, Actions. All three workflows read it, so one
variable moves the pool, the index and the migration together.

The pool is the **only** record of what is published. A version is published when its artifact is in
the pool, and `index.json` is a pure function of the directory. Regenerating it can never invent or
lose a version. To unpublish a version, delete its file and regenerate.

The `@` separator is in neither the ID charset nor the version charset, so both halves always parse.
The generator also opens every archive and compares the file name against the manifest inside it. A
mislabeled artifact fails the build instead of entering the index under the wrong version.

Git tags and GitHub Releases are written for changelogs only. Nothing reads them.

### Automated releases

> [!IMPORTANT]  
> You'll need to setup a **personal access token** with `read:packages` and put it in **Repository Settings > Secrets and variables > Actions** as `READ_PACKAGES_TOKEN`.  
> The workflows use it to download the Valenced API dependency. You may encounter a `401` error during build if you don't set it up.

Two workflows publish the repository. The CLI holds the release logic, and it never talks to a Git
host. Both workflows call it with local files. To port the repository to another host, you rewrite
the workflow steps and change no CLI code.

The workflows declare triggers, permissions and inputs only. Each step runs a script in
`.github/scripts/`, so you can run the same code on your machine and read a failure as a shell
error rather than a rendered YAML block.

`release.yml` runs on a push to `main`. It checks out the pool, then calls `plan-releases`, which
reads every `manifest.json` and lists the plugins whose version is not in the pool yet. The command
also refuses a downgrade. It fails when a manifest version is below the newest published version of
that plugin. The comparison uses the same order as the client, so a bare version wins over a labeled
one. You can promote `1.2.0-rc` to `1.2.0` without a failure.

The workflow then builds the planned plugins, copies the artifacts into the pool, regenerates the
index, and pushes **artifacts and index in one commit**. The branch never holds an index that points
at a file it does not have, and a run that fails part way publishes nothing. Re-running it is safe.

Because the pool is keyed by plugin ID, renaming a plugin folder keeps its release history.

Run the planner against a checkout of the published branch to see what a push would release:

```sh
git clone --branch gh-pages <your repo url> published
bun run plan-releases -- --pool published/pool
bun run plan-releases -- --pool published/pool --out plan.json
```

The planner writes nothing to the pool. `--pool` is required, because an absent directory looks like
an empty pool and would republish every version.

`publish-index.yml` runs on dispatch only. It regenerates `index.json` from the artifacts already in
the pool and commits it when it changed. Use it after you edit the `repo.config.json` channel
overrides, or after you delete an artifact to unpublish a version. Releasing does not need it.

### PR validation security warning

Pull requests from forks run in the context of the base repository. This workflow uses `pull_request_target`, which means it runs with the base repository's permissions and secrets.
This can be a security risk if the workflow executes untrusted code from the fork. You should configure pull requests to require maintainer approval by going to **Settings > Actions > General**, and set **Require approval for all external contributors**.

> [!NOTE]  
> By default, validation will fail for pull requests from forks. To acknowledge the security warning and allow the workflow to run, you must set the `ACKNOWLEDGE_PR_SECURITY_WARNING` repository variable to `true` in your repository settings.


### Serve a repository on your machine

You can test the full repository flow against your own builds: add the repository, browse it, install, and update.  
Build the ZIPs first, then start the dev server. The server regenerates the index and serves it beside the artifacts:

```sh
./gradlew packageAllPlugins   # or one package task
bun run serve                 # http://<your-lan-ip>:8080
```

Add the URL on the device as a repository. If the device cannot reach your IP, or if it blocks cleartext traffic, use loopback through ADB:

```sh
bun run serve -- --base-url http://127.0.0.1:8080
adb reverse tcp:8080 tcp:8080
```

The server rescans the dist folder on every index request.
Bump a manifest version, rebuild that plugin, and check for updates on the device. The new version will appear.
