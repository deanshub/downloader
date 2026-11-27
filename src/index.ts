// import { update } from './update/update'
import { setupBot } from './bot/bot'
import { loadFromTorrentsDir } from './torrents'
// import { setupAutoUpdate } from './updater'

// A stray failed Telegram call (e.g. a network blip) shouldn't take the whole bot down
process.on('unhandledRejection', (reason) => {
    console.error('Unhandled rejection:', reason)
})

// async function init(): Promise<void> {
// await update()
const bot = await setupBot()
await loadFromTorrentsDir(bot)
// setupAutoUpdate(bot).catch(console.warn)
// }

// process.on('uncaughtException', console.error)
// init()
// .catch(console.error)
