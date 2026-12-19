import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type HoltErrorCode, isHoltError, Repository } from '../src/index.js';
import { createSandbox, type Sandbox } from './helpers.js';

/** A valid 1×1 PNG. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

let sandbox: Sandbox;
beforeEach(async () => {
  sandbox = await createSandbox();
});
afterEach(async () => {
  await sandbox.cleanup();
});

const failsWith = (code: HoltErrorCode) => (error: unknown) => isHoltError(error, code);

async function project() {
  return (await Repository.init({ cwd: sandbox.root, name: 'Demo', context: sandbox.context }))
    .repository;
}

describe('project details', () => {
  it('stores title, description, link and tags, and renames the project everywhere', async () => {
    const repository = await project();
    await repository.updateDetails({
      name: 'Holt site',
      description: '  A portfolio for my code.  ',
      link: 'https://example.com/holt',
      tags: 'web, TypeScript , web',
    });
    const summary = await repository.summary();
    expect(summary).toMatchObject({
      name: 'Holt site',
      description: 'A portfolio for my code.',
      link: 'https://example.com/holt',
      tags: ['web', 'TypeScript'],
    });
    const reopened = await Repository.open(sandbox.root, sandbox.context);
    expect(reopened.config.name).toBe('Holt site');
    const [entry] = (await sandbox.context.global.readRegistry()).projects;
    expect(entry?.name).toBe('Holt site');
  });

  it('clears fields with empty values and validates the rest', async () => {
    const repository = await project();
    await repository.updateDetails({ description: 'x', link: 'https://a.dev', tags: ['a'] });
    await repository.updateDetails({ description: '', link: '', tags: '' });
    expect(repository.config).not.toHaveProperty('description');
    expect(repository.config).not.toHaveProperty('link');
    expect(repository.config).not.toHaveProperty('tags');
    await expect(repository.updateDetails({ link: 'javascript:alert(1)' })).rejects.toSatisfy(
      failsWith('INVALID_ARGUMENT'),
    );
    await expect(repository.updateDetails({ name: '  ' })).rejects.toSatisfy(
      failsWith('INVALID_ARGUMENT'),
    );
  });
});

describe('cover images', () => {
  it('copies a local image into .holt/media and replaces the previous one', async () => {
    const repository = await project();
    await sandbox.write('art/cover.png', PNG);
    await repository.setImage('art/cover.png');
    const image = repository.config.image;
    expect(image).toMatchObject({ kind: 'file', mime: 'image/png' });
    expect((await repository.readImage())?.data.equals(PNG)).toBe(true);

    const other = Buffer.concat([PNG, Buffer.from([0])]);
    await sandbox.write('art/other.png', other);
    await repository.setImage(join(sandbox.root, 'art', 'other.png'));
    expect(await readdir(join(sandbox.root, '.holt', 'media'))).toHaveLength(1);

    await repository.clearImage();
    expect(repository.config.image).toBeUndefined();
    expect(await readdir(join(sandbox.root, '.holt', 'media'))).toHaveLength(0);
  });

  it('keeps web addresses as they are', async () => {
    const repository = await project();
    await repository.setImage('https://example.com/cover.jpg');
    expect((await repository.summary()).image).toEqual({
      kind: 'url',
      url: 'https://example.com/cover.jpg',
    });
    expect(await repository.readImage()).toBeNull();
  });

  it('rejects files that are not real images', async () => {
    const repository = await project();
    await sandbox.write('fake.png', 'not a png');
    await sandbox.write('notes.txt', 'hello');
    await expect(repository.setImage('fake.png')).rejects.toSatisfy(failsWith('INVALID_ARGUMENT'));
    await expect(repository.setImage('notes.txt')).rejects.toSatisfy(failsWith('INVALID_ARGUMENT'));
    await expect(repository.setImage('missing.png')).rejects.toSatisfy(
      failsWith('INVALID_ARGUMENT'),
    );
  });

  it('ignores .holt/media in saves', async () => {
    const repository = await project();
    await sandbox.write('cover.png', PNG);
    await repository.setImage('cover.png');
    const { save } = await repository.save('first');
    expect(Object.keys(save.files).some((path) => path.startsWith('.holt/'))).toBe(false);
  });
});

describe('profile', () => {
  it('stores name, bio, link and avatar in the global config', async () => {
    const global = sandbox.context.global;
    await global.updateProfile({ name: 'Hideki', bio: 'I build tools.', link: 'https://h.dev' });
    await sandbox.write('me.png', PNG);
    await global.setAvatar('me.png', sandbox.root);
    const { user } = await global.readConfig();
    expect(user).toMatchObject({ name: 'Hideki', bio: 'I build tools.', link: 'https://h.dev/' });
    expect(user.avatar).toMatchObject({ kind: 'file', mime: 'image/png' });
    expect((await global.readAvatar())?.data.equals(PNG)).toBe(true);

    const config = JSON.parse(await readFile(global.configPath, 'utf8'));
    expect(config.user.avatar.file).toMatch(/^media\/avatar-[0-9a-f]{16}\.png$/);

    await global.clearAvatar();
    expect((await global.readConfig()).user.avatar).toBeUndefined();
  });

  it('switches the glass backdrop between neutral and color', async () => {
    const global = sandbox.context.global;
    expect((await global.readConfig()).ui.backdrop).toBe('color');
    await global.setConfigValue('ui.backdrop', 'neutral');
    expect((await global.readConfig()).ui.backdrop).toBe('neutral');
    await expect(global.setConfigValue('ui.backdrop', 'rainbow')).rejects.toSatisfy(
      failsWith('INVALID_ARGUMENT'),
    );
  });
});
