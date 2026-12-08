import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import {
  packageDir,
  packPackage,
  resolveBin,
  rootDir,
  runBin,
} from './helpers.mjs';

function withTempDir(run) {
  const dir = mkdtempSync(join(tmpdir(), 'lints-config-fixture-'));
  try {
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('the generated biome.json accepts a fixture through `extends`', () => {
  withTempDir((dir) => {
    // biome-config's own biome.json is `"root": false` (it is meant to be
    // extended, not run standalone), so it is exercised the way a real
    // consumer would use it: through a wrapping root config.
    writeFileSync(
      join(dir, 'biome.jsonc'),
      JSON.stringify({
        extends: [join(packageDir('biome-config'), 'biome.json')],
        vcs: { enabled: false, useIgnoreFile: false },
      }),
    );
    const fixture = join(dir, 'fixture.js');
    writeFileSync(fixture, "export const greeting = 'hello';\n");
    const biome = resolveBin('@biomejs/biome', 'biome');
    const result = runBin(biome, ['check', '--config-path', dir, fixture]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });
});

test('the packed biome config uses the consumer-installed schema', () => {
  withTempDir((dir) => {
    const packed = packPackage('biome-config', dir);
    const configDir = join(dir, 'node_modules', '@kurone-kito', 'biome-config');
    const biomeDir = join(dir, 'node_modules', '@biomejs', 'biome');
    mkdirSync(configDir, { recursive: true });
    mkdirSync(join(dir, 'node_modules', '@biomejs'), { recursive: true });
    const unpack = spawnSync(
      'tar',
      [
        '-xzf',
        basename(packed.filename),
        '-C',
        'node_modules/@kurone-kito/biome-config',
        '--strip-components=1',
      ],
      { cwd: dir, encoding: 'utf8' },
    );
    assert.equal(unpack.status, 0, unpack.stdout + unpack.stderr);
    symlinkSync(
      join(rootDir, 'node_modules', '@biomejs', 'biome'),
      biomeDir,
      'junction',
    );

    const shared = JSON.parse(
      readFileSync(join(configDir, 'biome.json'), 'utf8'),
    );
    assert.equal(Object.hasOwn(shared, '$schema'), false);
    assert.doesNotMatch(
      readFileSync(join(configDir, 'biome.yml'), 'utf8'),
      /^\s*['"]?\$schema['"]?\s*:/m,
    );

    const schema = './node_modules/@biomejs/biome/configuration_schema.json';
    const config = {
      $schema: schema,
      extends: ['@kurone-kito/biome-config'],
      vcs: { enabled: false, useIgnoreFile: false },
    };
    assert.doesNotThrow(() =>
      JSON.parse(readFileSync(join(dir, schema), 'utf8')),
    );
    writeFileSync(join(dir, 'biome.jsonc'), JSON.stringify(config));
    writeFileSync(
      join(dir, 'fixture.js'),
      "export const greeting = 'hello';\n",
    );
    const result = runBin(
      resolveBin('@biomejs/biome', 'biome'),
      ['check', 'fixture.js'],
      { cwd: dir },
    );
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.doesNotMatch(
      result.stdout + result.stderr,
      /schema.*(mismatch|does not match)/i,
    );
  });
});

test('the generated cspell.config.json accepts a fixture', () => {
  withTempDir((dir) => {
    writeFileSync(
      join(dir, 'fixture.txt'),
      'Hello world. This is a test file for cspell verification.\n',
    );
    const cspell = resolveBin('cspell', 'cspell');
    const configPath = join(packageDir('cspell-config'), 'cspell.config.json');
    // cspell resolves the config's `globRoot: "${cwd}"` against the process
    // cwd, so the fixture must be linted relative to that same directory.
    const result = runBin(
      cspell,
      ['lint', '--no-progress', '--config', configPath, 'fixture.txt'],
      { cwd: dir },
    );
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });
});

test('the generated .markdownlint.json accepts a fixture', () => {
  withTempDir((dir) => {
    const fixture = join(dir, 'fixture.md');
    writeFileSync(fixture, '# Fixture\n\nA short line.\n');
    const markdownlintCli2 = resolveBin(
      'markdownlint-cli2',
      'markdownlint-cli2',
    );
    const configPath = join(
      packageDir('markdownlint-config'),
      '.markdownlint.json',
    );
    const result = runBin(markdownlintCli2, ['--config', configPath, fixture]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });
});

test('the generated .markdownlint.json allows repeated heading text under different parents (siblings_only)', () => {
  withTempDir((dir) => {
    // Same changelog shape as the MD024 doc example: repeated "### Features"
    // headings are fine here because each has a different parent heading.
    const fixture = join(dir, 'fixture.md');
    writeFileSync(
      fixture,
      [
        '# Change log',
        '',
        '## 1.0.0',
        '',
        '### Features',
        '',
        '- Initial release.',
        '',
        '## 2.0.0',
        '',
        '### Features',
        '',
        '- Second release.',
        '',
      ].join('\n'),
    );
    const markdownlintCli2 = resolveBin(
      'markdownlint-cli2',
      'markdownlint-cli2',
    );
    const configPath = join(
      packageDir('markdownlint-config'),
      '.markdownlint.json',
    );
    const result = runBin(markdownlintCli2, ['--config', configPath, fixture]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });
});

test('the generated .markdownlint.json flags duplicate headings under the same parent', () => {
  withTempDir((dir) => {
    const fixture = join(dir, 'fixture.md');
    writeFileSync(
      fixture,
      [
        '# Change log',
        '',
        '## Features',
        '',
        '- First.',
        '',
        '## Features',
        '',
        '- Second.',
        '',
      ].join('\n'),
    );
    const markdownlintCli2 = resolveBin(
      'markdownlint-cli2',
      'markdownlint-cli2',
    );
    const configPath = join(
      packageDir('markdownlint-config'),
      '.markdownlint.json',
    );
    const result = runBin(markdownlintCli2, ['--config', configPath, fixture]);
    assert.notEqual(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout + result.stderr, /MD024/);
  });
});

test('the generated .markdownlint.json accepts a body H1 under a frontmatter title', () => {
  withTempDir((dir) => {
    // The frontmatter `title:` is a header, not visible body. It must not
    // make MD025 count a second top-level heading, and the body's own H1
    // satisfies MD041.
    const fixture = join(dir, 'fixture.md');
    writeFileSync(
      fixture,
      [
        '---',
        'title: Fixture',
        '---',
        '',
        '# Fixture',
        '',
        'A short line.',
        '',
      ].join('\n'),
    );
    const markdownlintCli2 = resolveBin(
      'markdownlint-cli2',
      'markdownlint-cli2',
    );
    const configPath = join(
      packageDir('markdownlint-config'),
      '.markdownlint.json',
    );
    const result = runBin(markdownlintCli2, ['--config', configPath, fixture], {
      cwd: dir,
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });
});

test('the generated .markdownlint.json rejects a body without a top-level heading under a frontmatter title', () => {
  withTempDir((dir) => {
    // The frontmatter `title:` is not a visible heading, so a body that
    // starts at H2 must still fail MD041.
    const fixture = join(dir, 'fixture.md');
    writeFileSync(
      fixture,
      [
        '---',
        'title: Fixture',
        '---',
        '',
        '## Installation',
        '',
        'A short line.',
        '',
      ].join('\n'),
    );
    const markdownlintCli2 = resolveBin(
      'markdownlint-cli2',
      'markdownlint-cli2',
    );
    const configPath = join(
      packageDir('markdownlint-config'),
      '.markdownlint.json',
    );
    const result = runBin(markdownlintCli2, ['--config', configPath, fixture], {
      cwd: dir,
    });
    assert.notEqual(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout + result.stderr, /MD041/);
  });
});

test('the generated .markdownlint.json does not check the first body heading against a frontmatter title', () => {
  withTempDir((dir) => {
    // A frontmatter `title:` is a header, not part of the visible body, so it must not act
    // as an implicit level-1 heading for MD001. A body starting at H3 is then
    // not an invalid increment. MD041 is disabled in this fixture config only
    // to isolate MD001, since it rightly rejects a body that does not start
    // at H1. Run from the temp dir, so the repository's own `.markdownlint.yml`
    // is not discovered and does not re-enable MD041.
    const fixture = join(dir, 'fixture.md');
    writeFileSync(
      fixture,
      [
        '---',
        'title: Fixture',
        '---',
        '',
        '### Installation',
        '',
        'A short line.',
        '',
      ].join('\n'),
    );
    const configPath = join(
      packageDir('markdownlint-config'),
      '.markdownlint.json',
    );
    const isolatedConfigPath = join(dir, 'isolated.json');
    writeFileSync(
      isolatedConfigPath,
      JSON.stringify({ extends: configPath, 'first-line-heading': false }),
    );
    const markdownlintCli2 = resolveBin(
      'markdownlint-cli2',
      'markdownlint-cli2',
    );
    const result = runBin(
      markdownlintCli2,
      ['--config', isolatedConfigPath, fixture],
      { cwd: dir },
    );
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });
});

test('the generated .commitlintrc.json accepts a conventional commit message', () => {
  const commitlint = resolveBin('@commitlint/cli', 'commitlint');
  const configPath = join(
    packageDir('commitlint-config'),
    '.commitlintrc.json',
  );
  const result = runBin(commitlint, ['--config', configPath], {
    input: 'feat: add fixture for commitlint verification\n',
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('the generated .commitlintrc.json rejects a non-conventional commit message', () => {
  const commitlint = resolveBin('@commitlint/cli', 'commitlint');
  const configPath = join(
    packageDir('commitlint-config'),
    '.commitlintrc.json',
  );
  const result = runBin(commitlint, ['--config', configPath], {
    input: 'not a conventional commit message\n',
  });
  assert.notEqual(result.status, 0, result.stdout + result.stderr);
});
