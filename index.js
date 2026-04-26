require("dotenv").config();

const http = require("http");
const PORT = process.env.PORT || 3000;

// Railway keep-alive
http.createServer((req, res) => {
  res.end("Bot is running");
}).listen(PORT, () => console.log("Web server running"));

const {
  Client,
  GatewayIntentBits,
  Partials,
  PermissionsBitField
} = require("discord.js");

const {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus
} = require("@discordjs/voice");

const play = require("play-dl");
const yts = require("yt-search");
const config = require("./config");

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.GuildMessageReactions
  ],
  partials: [Partials.Message, Partials.Channel, Partials.Reaction]
});

// ===== STORAGE =====
const queues = new Map();
const levels = new Map();

// ===== READY =====
client.once("ready", () => {
  console.log(`Logged in as ${client.user.tag}`);
});

// ===== MUSIC SYSTEM =====
async function playSong(guild, song) {
  const queue = queues.get(guild.id);
  if (!song) {
    queue.connection.destroy();
    queues.delete(guild.id);
    return;
  }

  try {
    const stream = await play.stream(song.url);
    const resource = createAudioResource(stream.stream, {
      inputType: stream.type
    });

    queue.player.play(resource);

    queue.player.once(AudioPlayerStatus.Idle, () => {
      queue.songs.shift();
      playSong(guild, queue.songs[0]);
    });
  } catch (err) {
    console.log("Error playing:", err);
    queue.songs.shift();
    playSong(guild, queue.songs[0]);
  }
}

// ===== EVENTS =====
client.on("messageCreate", async (msg) => {
  if (!msg.guild || msg.author.bot) return;

  const logChannel = msg.guild.channels.cache.get(config.logChannel);

  // ===== MESSAGE LOG =====
  if (logChannel) {
    logChannel.send(`📨 ${msg.author.tag}: ${msg.content}`);
  }

  // ===== LEVEL SYSTEM =====
  const xp = Math.floor(Math.random() * 10) + 5;
  const user = levels.get(msg.author.id) || { xp: 0, level: 0 };

  user.xp += xp;

  if (user.xp >= (user.level + 1) * 100) {
    user.level++;

    const levelChannel = msg.guild.channels.cache.get("1449379859456327700");
    if (levelChannel) {
      levelChannel.send(`${msg.author} leveled up to ${user.level}`);
    }

    const reward = config.levels.find(l => l.level === user.level);
    if (reward) {
      const role = msg.guild.roles.cache.get(reward.role);
      if (role) msg.member.roles.add(role);
    }
  }

  levels.set(msg.author.id, user);

  // ===== PREFIX =====
  if (!msg.content.startsWith(config.prefix)) return;

  const args = msg.content.slice(config.prefix.length).trim().split(/ +/);
  const cmd = args.shift().toLowerCase();

  // ===== BASIC =====
  if (cmd === "ping") return msg.reply("Pong!");

  // ===== MUSIC =====
  if (cmd === "play") {
    const query = args.join(" ");
    if (!query) return msg.reply("Provide a URL or keywords");

    const vc = msg.member.voice.channel;
    if (!vc) return msg.reply("Join a voice channel");

    let song;

    if (query.startsWith("http")) {
      song = { url: query, title: "Unknown" };
    } else {
      const res = await yts(query);
      if (!res.videos.length) return msg.reply("No results found");

      song = {
        url: res.videos[0].url,
        title: res.videos[0].title
      };
    }

    let queue = queues.get(msg.guild.id);

    if (!queue) {
      queue = {
        connection: null,
        player: createAudioPlayer(),
        songs: []
      };
      queues.set(msg.guild.id, queue);
    }

    queue.songs.push(song);

    if (!queue.connection) {
      queue.connection = joinVoiceChannel({
        channelId: vc.id,
        guildId: vc.guild.id,
        adapterCreator: vc.guild.voiceAdapterCreator
      });

      queue.connection.subscribe(queue.player);
    }

    if (queue.songs.length === 1) {
      playSong(msg.guild, queue.songs[0]);
    }

    msg.reply(`Added: ${song.title} 🎶`);
  }

  if (cmd === "skip") {
    const queue = queues.get(msg.guild.id);
    if (!queue) return msg.reply("Nothing playing");

    queue.player.stop();
    msg.reply("⏭ Skipped");
  }

  if (cmd === "stop") {
    const queue = queues.get(msg.guild.id);
    if (!queue) return msg.reply("Nothing playing");

    queue.songs = [];
    queue.player.stop();
    queue.connection.destroy();
    queues.delete(msg.guild.id);

    msg.reply("⏹ Stopped");
  }
});

// ===== LOGGING =====

// Message delete
client.on("messageDelete", msg => {
  const ch = msg.guild?.channels.cache.get(config.logChannel);
  if (ch) ch.send(`❌ Deleted: ${msg.content}`);
});

// Message edit
client.on("messageUpdate", (o, n) => {
  const ch = n.guild?.channels.cache.get(config.logChannel);
  if (ch) ch.send(`✏️ ${o.content} → ${n.content}`);
});

// Reaction add/remove
client.on("messageReactionAdd", (r, u) => {
  const ch = r.message.guild?.channels.cache.get(config.logChannel);
  if (ch) ch.send(`➕ ${u.tag} added reaction: ${r.emoji.name}`);
});

client.on("messageReactionRemove", (r, u) => {
  const ch = r.message.guild?.channels.cache.get(config.logChannel);
  if (ch) ch.send(`➖ ${u.tag} removed reaction: ${r.emoji.name}`);
});

// Role add/remove logs
client.on("guildMemberUpdate", (oldMember, newMember) => {
  const ch = newMember.guild.channels.cache.get(config.logChannel);
  if (!ch) return;

  const added = newMember.roles.cache.filter(r => !oldMember.roles.cache.has(r.id));
  const removed = oldMember.roles.cache.filter(r => !newMember.roles.cache.has(r.id));

  added.forEach(role => {
    ch.send(`➕ Role added to ${newMember.user.tag}: <@&${role.id}> (ID: ${role.id})`);
  });

  removed.forEach(role => {
    ch.send(`➖ Role removed from ${newMember.user.tag}: <@&${role.id}> (ID: ${role.id})`);
  });
});

// ===== LOGIN =====
client.login(process.env.TOKEN);
