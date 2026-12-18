import { CONFIG_KEYS, getConfigValue } from '@holt/core';
import { type Command, UsageError } from '../command.js';

export const configCommand: Command = {
  name: 'config',
  summary: 'Show or change your global settings',
  usage: `holt config                  list every setting
  holt config <key>            show one setting
  holt config <key> <value>    change it

Settings: ${CONFIG_KEYS.join(', ')}`,
  async run({ positionals }, { out, holt }) {
    const [key, ...rest] = positionals;
    if (key === undefined) {
      const config = await holt.global.readConfig();
      for (const name of CONFIG_KEYS) {
        out.line(`${out.color.accent(name.padEnd(10))} ${getConfigValue(config, name)}`);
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
