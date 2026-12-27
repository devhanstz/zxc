// ============================================================
// Import required modules
// ============================================================
import { serialize } from "../../lib/Serializer.js";
import fs from "fs";

const MAX_WARNINGS = 4;

// ============================================================
// JSON HELPERS (allsettings.json -> "antilink", one entry per group)
// ============================================================
const SETTINGS_FILE = './lib/allsettings.json';

function readAll() {
  if (!fs.existsSync(SETTINGS_FILE)) return {};
  return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')); // a broken file is never overwritten
}

function readJSON() {
  try { return readAll().antilink || {}; } catch { return {}; }
}

function writeJSON(value) {
  const all = readAll();
  all.antilink = value;
  fs.writeFileSync(SETTINGS_FILE + '.tmp', JSON.stringify(all, null, 2));
  fs.renameSync(SETTINGS_FILE + '.tmp', SETTINGS_FILE);
}

try { if (!readAll().antilink) writeJSON({}); } catch (e) { console.error("allsettings.json:", e.message); }

// ============================================================
// Main Antilink Handler
// ============================================================
export const handleAntilink = async (
  message,           // The message object
  client,            // WhatsApp client
  command,           // Command string (unused)
  isAdmin,           // Boolean: is sender admin?
  isBotAdmin,        // Boolean: is bot admin?
  isOwner            // Boolean: is sender owner?
) => {
  // ----------------------------------------------------------
  // Context info for forwarded messages (to avoid detection)
  // ----------------------------------------------------------
  const contextInfo = {
    contextInfo: {
      forwardingScore: 5,
      isForwarded: true,
      forwardedNewsletterMessageInfo: {
        newsletterName: "HansTz - Vortex-Xmd",
        newsletterJid: "120363421513037430@newsletter",
      },
    },
  };

  // Only the saved prefix works
  const body = message.body || "";
  const prefix = message.prefix;
  const commandText = body.startsWith(prefix)
    ? body.slice(prefix.length).trim().split(/\s+/)[0].toLowerCase()
    : "";

  const settings = readJSON();
  const group = () => (settings[message.from] ||= { active: false, action: null, warns: {} });
  const save = () => writeJSON(settings);

  // ----------------------------------------------------------
  // Handle ANTILINK COMMANDS (only admins can run these)
  // ----------------------------------------------------------
  if (commandText === "antilink") {
    // --- Check if it's a group ---
    if (!message.isGroup) {
      return await client.sendMessage(message.from, {
        text: "⚠️ Antilink is a group-only feature!",
        ...contextInfo,
      });
    }

    // --- Check if sender is admin ---
    if (!isAdmin) {
      return await client.sendMessage(message.from, {
        text: "❌ Only admins can use antilink settings!",
        ...contextInfo,
      });
    }

    // --- Check if bot is admin ---
    // This checks the BOT's own admin status in this group (not the
    // sender's) - WhatsApp only lets a group admin delete others'
    // messages or remove members, which antilink's "delete"/"kick"
    // actions need. If you see this, promote the bot's own WhatsApp
    // account to admin in this group's settings, then try again.
    if (!isBotAdmin) {
      return await client.sendMessage(message.from, {
        text: "⚠️ I'm not a group admin yet! Please promote this bot's account to admin in this group's settings (Group info → tap the bot → Make group admin), then try again.",
        ...contextInfo,
      });
    }

    // --- Get the full command arguments ---
    const args = body
      .slice(prefix.length).trim()
      .slice(commandText.length)
      .trim()
      .split(/\s+/);
    const subCommand = args[0] ? args[0].toLowerCase() : "";

    // --- SUB-COMMAND: "on" ---
    if (subCommand === "on") {
      group().active = true;
      save();
      return await client.sendMessage(message.from, {
        text:
          `━━━━✅ *Vortex Xmd AntiLink Activated* ✅━━━━\n` +
          `> 🚫 ${prefix}antilink off\n` +
          `> 🚫 ${prefix}antilink action delete | warn | kick 📌\n` +
          `> 🚫 ${prefix}antilink action kick 📌for kick user\n` +
          `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
        ...contextInfo,
      });
    }

    // --- SUB-COMMAND: "off" ---
    if (subCommand === "off") {
      Object.assign(group(), { active: false, action: null, warns: {} });
      save();
      return await client.sendMessage(message.from, {
        text: `━━━━❌ *Vortex Xmd Antilink Deactivated* ❌━━━━`,
        ...contextInfo,
      });
    }

    // --- SUB-COMMAND: "action" ---
    if (subCommand === "action") {
      // Check if antilink is currently ON
      if (!group().active) {
        return await client.sendMessage(message.from, {
          text: `⚠️ Antilink is OFF. Please turn it on using:\n> ${prefix}antilink on`,
          ...contextInfo,
        });
      }

      const action = args[1] ? args[1].toLowerCase() : "";
      const validActions = ["delete", "warn", "kick"];

      if (validActions.includes(action)) {
        group().action = action;
        save();
        return await client.sendMessage(message.from, {
          text: `✅ *Antilink action set to ${action.toUpperCase()}* ✅\n` +
                `━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
          ...contextInfo,
        });
      } else {
        return await client.sendMessage(message.from, {
          text: `⚡ *Invalid Action!*\n` +
                `> 🚫 ${prefix}antilink action delete | warn | kick\n` +
                `> 🚫 ${prefix}antilink action delete 📌only for delete\n` +
                `> 🚫 ${prefix}antilink action warn 📌for warning 4 to kick\n` +
                `> 🚫 ${prefix}antilink action kick ⚡\n` +
                `━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
          ...contextInfo,
        });
      }
    }

    // --- No valid sub-command: show help ---
    return await client.sendMessage(message.from, {
      text: `📌 *Vortex Xmd Antilink Usage:*\n` +
            `> ${prefix}antilink on ⚠️\n` +
            `> ${prefix}antilink off ⚠️\n` +
            `> ${prefix}antilink action delete | warn | kick ⚠️\n` +
            `━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
      ...contextInfo,
    });
  }

  // ----------------------------------------------------------
  // DETECT LINKS in messages (only if antilink is ON)
  // ----------------------------------------------------------
  if (
    settings[message.from]?.active &&
    message.body &&
    body.match(/https?:\/\/[^\s]+/)
  ) {
    // --- Ignore if not a group ---
    if (!message.isGroup) return;

    // Me, my bot, the owner and admins: ignore silently.
    // If the member list could not load we cannot know who is admin: do nothing.
    if (message.key.fromMe || isOwner || isAdmin || !message.hasMembers) return;

  try {
    // --- Ignore if it's the group's own invite link ---
    // --- This group's own invite link is allowed (silently) ---
    const code = await client.groupInviteCode(message.from).catch(() => null);
    if (code && body.includes(`chat.whatsapp.com/${code}`)) return;

    // --- Get the configured action ---
    const action = group().action;

    // --- If no action set, show warning ---
    if (!action) {
      return await client.sendMessage(message.from, {
        text: `⚠️ No action set! Use:\n` +
              `> ${prefix}antilink action delete | warn | kick\n` +
              `> ${prefix}antilink action warn 📌for warning 4 to kick\n` +
              `> ${prefix}antilink action kick ⚡`,
        ...contextInfo,
      });
    }

    // --- DELETE the message ---
    await client.sendMessage(message.from, {
      delete: message.key,
    });

    // --- ACTION: "delete" ---
    if (action === "delete") {
      return await client.sendMessage(message.from, {
        text: `🚫 *Link detected and deleted!*\n` +
              `> @${message.sender.split("@")[0]} Links are not allowed! ⚠️`,
        mentions: [message.sender],
        ...contextInfo,
      });
    }

    // --- ACTION: "warn" ---
    if (action === "warn") {
      const warns = (group().warns ||= {});
      const warnings = (warns[message.sender] = (warns[message.sender] || 0) + 1);
      save();

      const maxWarnings = MAX_WARNINGS;

      // If warnings >= max, KICK the user
      if (warnings >= maxWarnings) {
        await client.groupParticipantsUpdate(
          message.from,
          [message.sender],
          "remove"
        );
        delete warns[message.sender];
        save();

        return await client.sendMessage(message.from, {
          text: `🚫 @${message.sender.split("@")[0]} kicked after ${maxWarnings} warnings! 🚪`,
          mentions: [message.sender],
          ...contextInfo,
        });
      } else {
        return await client.sendMessage(message.from, {
          text: `⚠️ *Warning ${warnings}* for @${message.sender.split("@")[0]}\n` +
                `> Links are not allowed! Please avoid sending links.`,
          mentions: [message.sender],
          ...contextInfo,
        });
      }
    }

    // --- ACTION: "kick" ---
    if (action === "kick") {
      await client.groupParticipantsUpdate(
        message.from,
        [message.sender],
        "remove"
      );
      return await client.sendMessage(message.from, {
        text: `🚫 @${message.sender.split("@")[0]} kicked for sending a link! 🚪`,
        mentions: [message.sender],
        ...contextInfo,
      });
    }
  } catch (err) {
    // A delete/kick call here can fail if the bot's admin status changed
    // mid-session, or from a transient WhatsApp API error. Previously this
    // had no handling at all here, so such a failure would silently vanish
    // (only visible, if at all, in the outer catch in handler.js).
    console.error('Antilink link-detection action failed:', err.message);
  }
  }
};