import { Telegraf, Context } from 'telegraf'
import execa from 'execa'
import path from 'path'
import { set, get } from '../cbData'
import { download, cancelDownload } from '../torrents'
import { searchTorrents } from '../search'
import { isAdmin, setupAdmins, getAdmin } from './isAdmin'
import { defaultExtra } from './keyboard'
import { downloads, handleRefreshCall } from './downloads'
import { stripHtml } from '../stripHtml'
import { checkForUpdate } from '../updater'
import { getStorageDetails } from '../getStorageDetails'
import { getMemoryDetails } from '../getMemoryDetails'
import { deleteFile, filesCommand } from '../downloadedFiles'
import { reply } from './messages'
import { message } from 'telegraf/filters'
import { downloadFile } from '../download'
import { mnamer } from '../mnamer'
import SpeedTest from '@cloudflare/speedtest';

export async function setupBot(): Promise<Telegraf<Context>> {
    if (!process.env.BOT_TOKEN) {
        throw new Error('No BOT_TOKEN provided')
    }
    setupAdmins()

    let config
    if (process.env.LOCAL_API_ROOT) {
        config = {
            telegram: {
                apiRoot: process.env.LOCAL_API_ROOT,
            },
            handlerTimeout: 600_000,
        }
    }
    const bot = new Telegraf(process.env.BOT_TOKEN, config)

    bot.start((ctx) => {
        ctx.reply('Welcome', defaultExtra)
        if (!isAdmin(ctx)) {
            ctx.telegram.sendMessage(
                getAdmin(),
                `${ctx.from?.first_name} ${ctx.from?.last_name} (${ctx.from?.username} - ${ctx.from?.id}) started the bot`
            )
        }
    })

    bot.help((ctx) =>
        ctx.reply('type something to search for torrents', defaultExtra)
    )

    // bot.command('download', async (ctx) => {
    //     if (!isAdmin(ctx)) {
    //         ctx.reply(`You're not an admin so you can't download`)
    //         ctx.telegram.sendMessage(
    //             getAdmin(),
    //             `${ctx.from.first_name} ${ctx.from.last_name} (${ctx.from.username} - ${ctx.from.id}) tried to download`
    //         )
    //         return
    //     }
    //     const magnetURI = getCommandText('download', ctx.message.text)
    //     const torrent = await download(magnetURI)
    //     torrent
    //         .on('done', async () => {
    //             ctx.reply(`${torrent.name} Downloaded`)
    //             await refreshDlna()
    //         })
    //         .on('error', (e) => {
    //             ctx.replyWithHTML(
    //                 `<b>${stripHtml(
    //                     torrent.name
    //                 )}</b> failed to download</b>\n${stripHtml(e.toString())}`
    //             )
    //         })
    //         .on('ready', () => {
    //             downloads(ctx, torrent.infoHash)
    //         })
    // })

    bot.hears(/^magnet:\?xt=urn:[a-z0-9]+:[a-z0-9]{32}/i, async (ctx) => {
        if (!isAdmin(ctx)) {
            ctx.reply(`You're not an admin so you can't download`)
            ctx.telegram.sendMessage(
                getAdmin(),
                `${ctx.from?.first_name} ${ctx.from?.last_name} (${ctx.from?.username} - ${ctx.from?.id}) tried to download`
            )
            return
        }
        const magnetURI = ctx.message.text
        const torrent = await download(magnetURI)
        torrent
            .on('done', async () => {
                const downloadsDir = process.env.DOWNLOAD_DIR ?? process.cwd()
                const result = await mnamer(path.join(downloadsDir, torrent.name))
                if (result.moved) {
                    ctx.reply(`${result.filename} → ${result.destination}`)
                } else {
                    ctx.reply(`${torrent.name} → Downloads`)
                }
                await refreshDlna()
            })
            .on('error', (e) => {
                ctx.replyWithHTML(
                    `<b>${stripHtml(
                        torrent.name
                    )}</b> failed to download</b>\n${stripHtml(e.toString())}`
                )
            })
            .on('ready', () => {
                downloads(ctx, torrent.infoHash)
            })
    })

    bot.command('search', (ctx) => search(ctx, 'search'))

    bot.on('callback_query', async (ctx) => {
        if (!isAdmin(ctx)) {
            ctx.reply(`You're not an admin so you can't download`)
            ctx.telegram.sendMessage(
                getAdmin(),
                `${ctx.from?.first_name} ${ctx.from?.last_name} (${ctx.from?.username} - ${ctx.from?.id}) tried to download`
            )
            return
        }

        const callbackOriginalData = (ctx.callbackQuery as { data: string })
            .data

        console.log('getting cbData', callbackOriginalData)
        const cbData = get(callbackOriginalData)
        if (cbData) {
            console.log('cbData.type', cbData.type)
            if (cbData.type === 'download') {
                try {
                    console.log('cbData.data', cbData.data)
                    const torrent = await download(cbData.data)
                    torrent
                        .on('done', async () => {
                            console.log('done downloading')
                            const downloadsDir = process.env.DOWNLOAD_DIR ?? process.cwd()
                            const result = await mnamer(path.join(downloadsDir, torrent.name))
                            if (result.moved) {
                                ctx.replyWithHTML(stripHtml(`${result.filename} → ${result.destination}`)).catch(console.warn)
                            } else {
                                ctx.replyWithHTML(stripHtml(`${torrent.name} → Downloads`)).catch(console.warn)
                            }
                        })
                        .on('error', (e) => {
                            console.error('error downloading', e)
                            ctx.replyWithHTML(
                                stripHtml(`${
                                    torrent.name
                                } Failed to download\n${e.toString()}`)
                            ).catch(console.warn)
                        })
                        .on('ready', () => {
                            console.log('torrent ready')
                            downloads(ctx, torrent.infoHash)
                        })
                        // .on('warning', (e) => {
                        //     console.error('warning downloading', e)
                        //     ctx.replyWithHTML(
                        //         stripHtml(`${
                        //             torrent.name
                        //         } Warning\n${e.toString()}`)
                        //     ).catch(console.warn)
                        // })

                } catch (error) {
                    console.error(error)
                    ctx.reply(`Can't, please try later`, defaultExtra)
                }
            } else if (cbData.type === 'cancel') {
                if (cancelDownload(cbData.data)) {
                    ctx.reply(`Canceled`, defaultExtra)
                } else {
                    ctx.reply(`Can't find the torrent to cancel`, defaultExtra)
                }
            } else if (cbData.type === 'refresh') {
                await handleRefreshCall(cbData.data, ctx)
            }
        } else if (callbackOriginalData === 'delete') {
            deleteFile(
                (ctx.callbackQuery.message as { text: string }).text
            ).then(
                () => {
                    ctx.answerCbQuery('Deleted')
                },
                (e) => {
                    ctx.reply(
                        `Couldn't delete file\n${e.toString()}`,
                        defaultExtra
                    )
                }
            )
        } else if (/^filesPage\d+/.test(callbackOriginalData)) {
            const page = parseInt(callbackOriginalData.replace('filesPage', ''))
            filesCommand(ctx, page)
        } else {
            ctx.reply(`Can't, please try later`, defaultExtra)
        }
    })

    // bot.command('movies', async (ctx) => search(ctx, 'movies'))
    bot.command('downloads', async (ctx) => downloads(ctx))

    bot.command('refresh', async (ctx) => {
        await refreshDlna()
        return reply(ctx, 'Refreshed')
    })

    bot.command('check', async (ctx) => {
        const updateMessage = await checkForUpdate()
        if (updateMessage) {
            reply(ctx, updateMessage, { parse_mode: 'HTML' })
        } else {
            reply(ctx, `No updates available`)
        }
    })


    bot.command('speed', async (ctx) => {
        const speedtest = new SpeedTest()
        speedtest.onFinish = results => {
            console.log(results.getSummary());
            const summary = results.getSummary()
            ctx.replyWithHTML(`Download: ${summary.download} Mbps\nUpload: ${summary.upload} Mbps\nLatency: ${summary.latency} ms\nJitter: ${summary.jitter} ms`)
        }
        speedtest.onError = e => {
            console.error(e)
            ctx.reply(`Error running speed test: ${e}`)
        }
    })


    bot.command('kill', async (ctx) => {
        throw new Error('Killed')
    })
    bot.command('reset', async (ctx) => {
        bot.stop()
        setupBot()
    })

    bot.command('storage', async (ctx) => {
        const storageDetails = await getStorageDetails()
        ctx.replyWithHTML(
            `<b>${storageDetails.freeSpace} (${storageDetails.freePercentage}%)</b> Free\n${storageDetails.takenSpace} of ${storageDetails.totalSpace} taken`
        )
    })

    bot.command('memory', async (ctx) => {
        const memoryDetails = await getMemoryDetails()
        ctx.replyWithHTML(
            `<b>${memoryDetails.processMemoryString}</b> Used\nHeap ${memoryDetails.heapUsedString} used (${memoryDetails.heapPercentageString})`
        )
    })

    bot.command('files', async (ctx) => {
        await filesCommand(ctx, 0)
    })

    bot.on(message('video'), async (ctx) => {
        try {
            const video = ctx.message.video
            await ctx.reply(`Downloading "${video.file_name ?? 'video'}"...`)
            const filename = await getVideoFilename(ctx.message.caption)
            let file: URL
            try {
                file = await ctx.telegram.getFileLink(video.file_id)
            } catch (e: any) {
                if (e?.response?.error_code === 400) {
                    await ctx.reply(`Can't download "${video.file_name ?? filename}" - file is unavailable (possibly forwarded from another bot)`)
                    return
                }
                throw e
            }
            const downloadsDir = process.env.DOWNLOAD_DIR ?? process.cwd()
            await downloadFile(file.href, filename)
            const result = await mnamer(path.join(downloadsDir, filename))
            if (result.moved) {
                await ctx.reply(`${result.filename} → ${result.destination}`)
            } else {
                await ctx.reply(`${filename} → Downloads`)
            }
        } catch (error) {
            console.error('Error processing video:', error)
            const name = ctx.message.video?.file_name ?? 'unknown'
            await ctx.reply(`Error processing "${name}"`).catch(() => {})
        }
    })

    bot.on(message('document'), async (ctx) => {
        const doc = ctx.message.document
        const isVideo = doc.mime_type?.startsWith('video/') || /\.(mp4|mkv|avi|mov|wmv|flv|webm)$/i.test(doc.file_name ?? '')
        if (!isVideo) return
        try {
            await ctx.reply(`Downloading "${doc.file_name ?? 'file'}"...`)
            const ext = doc.file_name?.match(/\.[a-zA-Z0-9]{2,4}$/)?.[0] ?? '.mp4'
            const filename = await getVideoFilename(ctx.message.caption ?? doc.file_name, ext)
            let file: URL
            try {
                file = await ctx.telegram.getFileLink(doc.file_id)
            } catch (e: any) {
                if (e?.response?.error_code === 400) {
                    await ctx.reply(`Can't download "${doc.file_name ?? filename}" - file is unavailable (possibly forwarded from another bot)`)
                    return
                }
                throw e
            }
            const downloadsDir = process.env.DOWNLOAD_DIR ?? process.cwd()
            await downloadFile(file.href, filename)
            const result = await mnamer(path.join(downloadsDir, filename))
            if (result.moved) {
                await ctx.reply(`${result.filename} → ${result.destination}`)
            } else {
                await ctx.reply(`${filename} → Downloads`)
            }
        } catch (error) {
            console.error('Error processing document:', error)
            const name = doc.file_name ?? 'unknown'
            await ctx.reply(`Error processing "${name}"`).catch(() => {})
        }
    })

    bot.on(message('text'), (ctx) => {
        search(ctx, 'search')
    })

    bot.catch((err: any) => {
        console.error('Unhandled bot error:', err)
    })

    launchWithRetry(bot)

    console.log('Bot started')
    bot.telegram.sendMessage(getAdmin(), 'Bot started').catch(console.warn)

    // Enable graceful stop
    // process.once('SIGINT', () => bot.stop('SIGINT'))
    // process.once('SIGTERM', () => bot.stop('SIGTERM'))
    return bot
}

const POLLING_RETRY_MS = 5_000

// Telegraf's polling only retries its own FetchError type. Under Bun a network
// failure surfaces as a TypeError (telegraf can't rewrite the read-only error
// message), so polling stops and launch() rejects. Relaunch instead of crashing.
async function launchWithRetry(bot: Telegraf<Context>) {
    while (true) {
        try {
            await bot.launch()
            // launch() resolves only when polling was stopped deliberately
            console.log('Bot killed')
            await bot.telegram.sendMessage(getAdmin(), 'Bot killed').catch(console.warn)
            process.exit(1)
        } catch (error: any) {
            if (error?.response?.error_code === 401) {
                console.error('Invalid BOT_TOKEN, exiting:', error)
                process.exit(1)
            }
            console.warn(`Polling failed, retrying in ${POLLING_RETRY_MS / 1000}s:`, error?.message ?? error)
            await new Promise((resolve) => setTimeout(resolve, POLLING_RETRY_MS))
        }
    }
}

// Filesystems cap names at 255 bytes; keep names short and readable
const MAX_FILENAME_LENGTH = 80
// Captions often append a plot summary / uploader credits after the title — drop everything from there on
const DESCRIPTION_MARKERS = /\b(summary|synopsis|plot|genres?|uploaded|was uploaded)\b[\s\S]*$/i

function truncateAtWord(text: string, max: number): string {
    if (text.length <= max) return text
    const cut = text.slice(0, max)
    const lastSpace = cut.lastIndexOf(' ')
    return (lastSpace > max / 2 ? cut.slice(0, lastSpace) : cut).trim()
}

export async function getVideoFilename(caption?: string, ext = '.mp4'): Promise<string> {
    const filename = caption ?? `${Date.now()}`
    // Normalize separators to spaces and strip emoji
    const normalized = filename
        .replace(/[\u{1F000}-\u{1FFFF}]/gu, '')
        .replace(/\.[a-zA-Z0-9]{2,4}$/, '')
        .replace(/[_\-\.]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()

    let translated = normalized
    if (/[^\x00-\x7F]/.test(normalized)) {
        try {
            const translate = (await import('translate')).default
            const result = await translate(normalized, { to: 'en', from: 'he' })
            if (result && /[a-zA-Z]/.test(result)) {
                translated = result
            }
        } catch {}
    }

    const cleanedFilename = truncateAtWord(
        translated
            .replace(/https?:\/\/\S+/gi, '')
            .replace(DESCRIPTION_MARKERS, '')
            .replace(/[^a-zA-Z0-9\s\.\-]/g, '')
            .replace(/[\s\.]+$/, '')
            .trim(),
        MAX_FILENAME_LENGTH - ext.length
    ).replace(/\s+/g, '_')
    if (!cleanedFilename) {
        return `${Date.now()}${ext}`
    }
    return `${cleanedFilename}${ext}`
}

function getCommandText(command: string, text: string): string {
    return text.replace(`/${command} `, '')
}

async function search(ctx: Context, command: string) {
    // @ts-ignore
    const searchTerm = getCommandText(command, ctx.message.text)
    const category = command === 'movies' ? 'Movies' : undefined
    const torrents = await searchTorrents(searchTerm, category)

    torrents
        .sort((a, b) => a.seeders - b.seeders)
        .forEach(async (torrent) => {
            const key = set({ data: torrent.magnet, type: 'download' })
            ctx.replyWithHTML(
                `<b>${torrent.size}</b>\n${stripHtml(torrent.title)}`,
                {
                    reply_markup: {
                        inline_keyboard: [
                            [
                                {
                                    text: '📥 Download',
                                    callback_data: key,
                                },
                                // {
                                //     text: '🔗 Description',
                                //     url: torrent.desc,
                                // },
                            ],
                        ],
                        remove_keyboard: true,
                        resize_keyboard: true,
                    },
                }
            ).catch(e=>{
                console.warn({
                    title: torrent.title,
                    size: torrent.size,
                    desc: torrent.desc,
                    key
                })
                console.warn(e)
            })
        })
    if (torrents.length === 0) {
        ctx.reply('No torrents found', defaultExtra)
    }
}

async function refreshDlna(): Promise<void> {
    void execa('sudo', ['service', 'minidlna', 'force-reload'])

    void execa('sudo', ['service', 'minidlna', 'restart'], {
        cwd: process.cwd(),
    })
}
