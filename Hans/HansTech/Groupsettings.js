import { cmd } from '../../lib/commandRegistry.js';
import fs from 'fs';
import cron from 'node-cron';
import moment from 'moment-timezone';
import { checkGroupAdmins } from '../../lib/groupAdmin.js';

let scheduledTasks = {};
// the same group can be scheduled by different paired numbers: keep their timers apart
const taskId = (sock, jid, setting) => `${sock?.sessionNumber || ''}|${jid}|${setting}`;

function schedule(sock, jid, setting, time) {
  const [hour, minute] = moment(time, ['h:mm A', 'hh:mm A']).format('HH:mm').split(':').map(Number);
  const id = taskId(sock, jid, setting);
  scheduledTasks[id]?.stop();
  scheduledTasks[id] = cron.schedule(`${minute} ${hour} * * *`, async () => {
    try {
      await sock.groupSettingUpdate(jid, setting === 'close' ? 'announcement' : 'not_announcement');
      await sock.sendMessage(jid, { text: `Group successfully ${setting === 'close' ? 'closed' : 'opened'}.` });
    } catch (err) {
      console.error('Scheduled group task error:', err.message);
    }
  }, { timezone: 'Africa/Nairobi' });
}

// -------------------- JSON HELPERS (allsettings.json -> "groupschedule") --------------------
const SETTINGS_FILE = './lib/allsettings.json';

function readAll() {
  if (!fs.existsSync(SETTINGS_FILE)) return {};
  return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); // a broken file is never overwritten
}

function readJSON() {
  try { return readAll().groupschedule || {}; } catch { return {}; }
}

function writeJSON(value) {
  const all = readAll();
  all.groupschedule = value;
  fs.writeFileSync(SETTINGS_FILE + '.tmp', JSON.stringify(all, null, 2));
  fs.renameSync(SETTINGS_FILE + '.tmp', SETTINGS_FILE);
}

// Re-create saved schedules after a restart / reconnect
const restoredFor = new WeakSet();
setInterval(() => {
  for (const sock of global.allSockets?.() || []) {
    if (restoredFor.has(sock)) continue;
    restoredFor.add(sock);
    global.runAsSock(sock, () => { // read that number's own schedules
      for (const [jid, times] of Object.entries(readJSON())) {
        for (const [setting, time] of Object.entries(times)) schedule(sock, jid, setting, time);
      }
    });
  }
}, 1000).unref();

cmd({
  pattern: "group",
  alias: ["gcsettings", "gcset"],
  desc: "Group settings",
  category: "group",
  react: "⚙️",
}, async (m, gss) => {
  try {
    const prefix = m.prefix;
    const text = m.text || '';

    if (!m.isGroup) return m.reply("*📛 THIS COMMAND CAN ONLY BE USED IN GROUPS*");
    const groupMetadata = await gss.groupMetadata(m.from);
    const participants = groupMetadata.participants;
    const botNumber = await gss.decodeJid(gss.user.id);
    const { isBotAdmins: botAdmin, isAdmins: senderAdmin } = checkGroupAdmins(gss, participants, m);

    if (!botAdmin) return m.reply("*📛 BOT MUST BE AN ADMIN TO USE THIS COMMAND. Promote the bot to admin in this group's settings first.*");
    if (!senderAdmin) return m.reply("*📛 YOU MUST BE AN ADMIN TO USE THIS COMMAND*");

    const args = text.trim().split(/\s+/);
    if (args.length < 1 || !args[0]) return m.reply(`Please specify a setting (open/close) and optionally a time.\n\nExample:\n*${prefix}group open* or *${prefix}group open 04:00 PM*`);

    const groupSetting = args[0].toLowerCase();
    const time = args.slice(1).join(' ');

    if (groupSetting === 'schedule' && time.toLowerCase() === 'off') {
      for (const x of ['open', 'close']) {
        scheduledTasks[taskId(gss, m.from, x)]?.stop();
        delete scheduledTasks[taskId(gss, m.from, x)];
      }
      const saved = readJSON();
      delete saved[m.from];
      writeJSON(saved);
      return m.reply('Schedules removed for this group.');
    }

    if (!time) {
      if (groupSetting === 'close') {
        await gss.groupSettingUpdate(m.from, 'announcement');
        return m.reply("Group successfully closed.");
      } else if (groupSetting === 'open') {
        await gss.groupSettingUpdate(m.from, 'not_announcement');
        return m.reply("Group successfully opened.");
      } else {
        return m.reply(`Invalid setting. Use "open" to open the group and "close" to close the group.\n\nExample:\n*${prefix}group open* or *${prefix}group close*`);
      }
    }

    if (!/^\d{1,2}:\d{2}\s*(?:AM|PM)$/i.test(time)) {
      return m.reply(`Invalid time format. Use HH:mm AM/PM format.\n\nExample:\n*${prefix}group open 04:00 PM*`);
    }

    if (!['open', 'close'].includes(groupSetting)) return m.reply('Use "open" or "close".');
    schedule(gss, m.from, groupSetting, time);
    const saved = readJSON();
    (saved[m.from] ||= {})[groupSetting] = time;
    writeJSON(saved);

    m.reply(`Group will be set to "${groupSetting}" at ${time} (East Africa Time).`);
  } catch (error) {
    console.error('Error:', error);
    m.reply('An error occurred while processing the command.');
  }
});
