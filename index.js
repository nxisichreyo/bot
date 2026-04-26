require("dotenv").config();

const http = require("http");
const PORT = process.env.PORT || 3000;

// Railway keep alive
http.createServer((req, res) => {
  res.end("Bot is running");
}).listen(PORT);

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
      inputType: stream.type,
      inlineVolume: true
    });

    resource.volume.setVolume(queue.volume);

    queue.player.play(resource);

    queue.player.once(AudioPlayerStatus.Idle, () => {
      queue.songs.shift();
      playSong(guild, queue.songs[0]);
    });
  } catch (err) {
    console.log("Error:", err);
    queue.songs.shift();
    playSong(guild, queue.songs[0]);
  }
}

// ===== EVENTS =====
client.on("messageCreate", async (msg) => {
  if (!msg.guild || msg.author.bot) return;

  const logChannel = msg.guild.channels.cache.get(config.logChannel);

  // MESSAGE LOG
  if (logChannel) {
    logChannel.send(`📨 ${msg.author.tag}: ${msg.content}`);
  }

  // LEVEL SYSTEM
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

  // PREFIX
  if (!msg.content.startsWith(config.prefix)) return;

  const args = msg.content.slice(config.prefix.length).trim().split(/ +/);
  const cmd = args.shift().toLowerCase();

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
        songs: [],
        volume: 0.5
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

    msg.reply(`🎶 Added: ${song.title}`);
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

  if (cmd === "queue") {
    const queue = queues.get(msg.guild.id);
    if (!queue || queue.songs.length === 0)
      return msg.reply("Queue is empty");

    const list = queue.songs
      .map((s, i) => `${i + 1}. ${s.title}`)
      .join("\n");

    msg.reply(`🎶 Queue:\n${list}`);
  }

  if (cmd === "volume") {
    const queue = queues.get(msg.guild.id);
    if (!queue) return msg.reply("Nothing playing");

    const vol = parseInt(args[0]);
    if (!vol || vol < 0 || vol > 200)
      return msg.reply("Volume must be 0-200");

    queue.volume = vol / 100;

    const resource = queue.player.state.resource;
    if (resource?.volume) {
      resource.volume.setVolume(queue.volume);
    }

    msg.reply(`🔊 Volume set to ${vol}%`);
  }
});

// ===== LOGGING =====

// delete
client.on("messageDelete", msg => {
  const ch = msg.guild?.channels.cache.get(config.logChannel);
  if (ch) ch.send(`❌ Deleted: ${msg.content}`);
});

// edit
client.on("messageUpdate", (o, n) => {
  const ch = n.guild?.channels.cache.get(config.logChannel);
  if (ch) ch.send(`✏️ ${o.content} → ${n.content}`);
});

// reactions
client.on("messageReactionAdd", (r, u) => {
  const ch = r.message.guild?.channels.cache.get(config.logChannel);
  if (ch) ch.send(`➕ ${u.tag} added reaction: ${r.emoji.name}`);
});

client.on("messageReactionRemove", (r, u) => {
  const ch = r.message.guild?.channels.cache.get(config.logChannel);
  if (ch) ch.send(`➖ ${u.tag} removed reaction: ${r.emoji.name}`);
});

// roles
client.on("guildMemberUpdate", (oldMember, newMember) => {
  const ch = newMember.guild.channels.cache.get(config.logChannel);
  if (!ch) return;

  const added = newMember.roles.cache.filter(r => !oldMember.roles.cache.has(r.id));
  const removed = oldMember.roles.cache.filter(r => !newMember.roles.cache.has(r.id));

  added.forEach(role => {
    ch.send(`➕ Role added: <@&${role.id}> (ID: ${role.id})`);
  });

  removed.forEach(role => {
    ch.send(`➖ Role removed: <@&${role.id}> (ID: ${role.id})`);
  });
});

// ===== LOGIN =====
client.login(process.env.TOKEN);
