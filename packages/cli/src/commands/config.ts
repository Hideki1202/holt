import { CONFIG_KEYS, getConfigValue, Repository } from '@holt/core';
import { type Command, type CommandContext, type ParsedArgs, UsageError } from '../command.js';

const text = (value: unknown) => (typeof value === 'string' ? value : undefined);

/** `holt config project`: the portfolio details of the current project. */
async function projectDetails({ values }: ParsedArgs, { cwd, out, holt }: CommandContext) {
  const repository = await Repository.open(cwd, holt);
  const title = text(values.title);
  const description = text(values.description);
  const link = text(values.link);
  const tags = text(values.tags);
  const image = text(values.image);
  const changed = [title, description, link, tags, image].some((value) => value !== undefined);

  if (image !== undefined && values['no-image'] === true) {
    throw new UsageError('Use --image or --no-image, not both.');
  }
  if (
    title !== undefined ||
    description !== undefined ||
    link !== undefined ||
    tags !== undefined
  ) {
    await repository.updateDetails({
      ...(title !== undefined ? { name: title } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(link !== undefined ? { link } : {}),
      ...(tags !== undefined ? { tags } : {}),
    });
  }
  if (image !== undefined) await repository.setImage(image, cwd);
  if (values['no-image'] === true) await repository.clearImage();

  const config = repository.config;
  const { color } = out;
  if (changed || values['no-image'] === true) out.success('Project details saved.');
  out.line(`${color.accent('title'.padEnd(12))} ${config.name}`);
  out.line(`${color.accent('description'.padEnd(12))} ${config.description ?? color.dim('—')}`);
  out.line(`${color.accent('link'.padEnd(12))} ${config.link ?? color.dim('—')}`);
  out.line(`${color.accent('tags'.padEnd(12))} ${config.tags?.join(', ') ?? color.dim('—')}`);
  const cover =
    config.image?.kind === 'url'
      ? config.image.url
      : config.image
        ? `${config.image.file} ${color.dim('(stored in .holt)')}`
        : color.dim('—');
  out.line(`${color.accent('image'.padEnd(12))} ${cover}`);
  return 0;
}

/** `holt config profile`: the person shown on the portfolio page. */
async function profile({ values }: ParsedArgs, { cwd, out, holt }: CommandContext) {
  const name = text(values.name);
  const bio = text(values.bio);
  const link = text(values.link);
  const avatar = text(values.avatar);
  if (avatar !== undefined && values['no-avatar'] === true) {
    throw new UsageError('Use --avatar or --no-avatar, not both.');
  }
  const changed =
    [name, bio, link, avatar].some((value) => value !== undefined) || values['no-avatar'] === true;

  if (name !== undefined || bio !== undefined || link !== undefined) {
    await holt.global.updateProfile({
      ...(name !== undefined ? { name } : {}),
      ...(bio !== undefined ? { bio } : {}),
      ...(link !== undefined ? { link } : {}),
    });
  }
  if (avatar !== undefined) await holt.global.setAvatar(avatar, cwd);
  if (values['no-avatar'] === true) await holt.global.clearAvatar();

  const { user } = await holt.global.readConfig();
  const { color } = out;
  if (changed) out.success('Profile saved.');
  out.line(`${color.accent('name'.padEnd(8))} ${user.name}`);
  out.line(`${color.accent('bio'.padEnd(8))} ${user.bio || color.dim('—')}`);
  out.line(`${color.accent('link'.padEnd(8))} ${user.link || color.dim('—')}`);
  const picture =
    user.avatar?.kind === 'url'
      ? user.avatar.url
      : user.avatar
        ? `${user.avatar.file} ${color.dim(`(stored in ${holt.global.home})`)}`
        : color.dim('—');
  out.line(`${color.accent('avatar'.padEnd(8))} ${picture}`);
  return 0;
}

export const configCommand: Command = {
  name: 'config',
  summary: 'Show or change settings, your profile and project details',
  usage: `holt config                          list every setting
  holt config <key> [value]            show or change one (${CONFIG_KEYS.join(', ')})

  holt config project [options]        portfolio details of the current project
      -t, --title <text>               title (the project name)
      -d, --description <text>         short description ("" clears it)
      -i, --image <path|url>           cover image: a PNG/JPEG/WebP/GIF file or an http(s) URL
          --no-image                   remove the cover
      -l, --link <url>                 website or repository ("" clears it)
          --tags <a,b,c>               comma-separated tags ("" clears them)

  holt config profile [options]        you, on the portfolio page
      -n, --name <text>                your name (also the author of saves)
      -b, --bio <text>                 a short presentation
      -a, --avatar <path|url>          your picture
          --no-avatar                  remove it
      -l, --link <url>                 your site or profile`,
  options: {
    title: { type: 'string', short: 't' },
    description: { type: 'string', short: 'd' },
    image: { type: 'string', short: 'i' },
    'no-image': { type: 'boolean' },
    link: { type: 'string', short: 'l' },
    tags: { type: 'string' },
    name: { type: 'string', short: 'n' },
    bio: { type: 'string', short: 'b' },
    avatar: { type: 'string', short: 'a' },
    'no-avatar': { type: 'boolean' },
  },
  async run(args, context) {
    const { positionals } = args;
    const { out, holt } = context;
    const [key, ...rest] = positionals;
    if (key === 'project') return projectDetails({ ...args, positionals: rest }, context);
    if (key === 'profile') return profile({ ...args, positionals: rest }, context);

    if (key === undefined) {
      const config = await holt.global.readConfig();
      for (const name of CONFIG_KEYS) {
        const value = getConfigValue(config, name);
        out.line(`${out.color.accent(name.padEnd(12))} ${value || out.color.dim('—')}`);
      }
      out.line(out.color.dim(`Stored in ${holt.global.configPath}`));
      return 0;
    }
    if (rest.length === 0) {
      out.line(getConfigValue(await holt.global.readConfig(), key));
      return 0;
    }
    const value = rest.join(' ');
    if (value.trim() === '') throw new UsageError(`Give a value for ${key}.`);
    const config = await holt.global.setConfigValue(key, value);
    out.success(`${key} = ${getConfigValue(config, key)}`);
    return 0;
  },
};
