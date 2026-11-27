import { describe, it, expect } from 'vitest'
import { getVideoFilename } from './bot'

describe('getVideoFilename', () => {
    it('should return timestamp-based name when no caption', async () => {
        const result = await getVideoFilename()
        expect(result).toMatch(/^\d+\.mp4$/)
    })

    it('should keep ASCII-only captions as-is', async () => {
        const result = await getVideoFilename('my video 720p')
        expect(result).toBe('my_video_720p.mp4')
    })

    it('should translate Hebrew caption to English', async () => {
        const result = await getVideoFilename('שלום עולם')
        console.log('Hebrew only:', result)
        expect(result).toMatch(/\.mp4$/)
        expect(result).not.toMatch(/[\u0590-\u05FF]/)
        expect(result.length).toBeGreaterThan(4)
    })

    it('should handle mixed Hebrew and ASCII', async () => {
        const result = await getVideoFilename('אבא מטפלת - עונה 5 720p HDTV')
        console.log('Mixed:', result)
        expect(result).toMatch(/\.mp4$/)
        expect(result).not.toMatch(/[\u0590-\u05FF]/)
        expect(result).toMatch(/5/)
        expect(result).toMatch(/720p/)
        expect(result).toMatch(/HDTV/)
    })

    it('should handle underscores and dashes in caption', async () => {
        const result = await getVideoFilename('אבא_מטפלת_-_עונה_5_720p_HDTV')
        console.log('With underscores:', result)
        expect(result).toMatch(/\.mp4$/)
        expect(result).not.toMatch(/[\u0590-\u05FF]/)
        expect(result).toMatch(/720p/)
    })

    it('should strip emoji', async () => {
        const result = await getVideoFilename('אבא מטפלת 🤬 720p')
        console.log('With emoji:', result)
        expect(result).toMatch(/\.mp4$/)
        expect(result).not.toMatch(/[\u{1F000}-\u{1FFFF}]/u)
        expect(result).toMatch(/720p/)
    })

    it('should cut off summaries and keep names short', async () => {
        const captions = [
            'Nothing Happened Season 1 Episode 1 Quality 1080p Broadcast Date 112612 Summary Alon and Naama have been happily married for 16 years. One night Naama discovers on Alons phone a message sent by another woman which undermines everything Naama thought about her relationship.',
            'Moana Year of release 2026 Movie length 1 hour and 55 minutes Type and quality 1080p WEB DL Audio DDP5 1 Dubbed in Hebrew Genres action comedy adventure synopsis Live action version of Disneys hit https://t.me/joinToChannelsTAbot',
            'Moana 2 Release Year 2024 Quality 1080P WEBDL Dubbed in Hebrew After receiving an unexpected call from her heavenly ancestors Moana must navigate her way to the distant days of Oceania and jump into the dangerous and lost waters',
        ]
        for (const caption of captions) {
            const result = await getVideoFilename(caption)
            expect(result.length).toBeLessThanOrEqual(80)
            expect(result).toMatch(/\.mp4$/)
            expect(result).not.toMatch(/summary|synopsis|http/i)
        }
        expect(await getVideoFilename(captions[0])).toBe('Nothing_Happened_Season_1_Episode_1_Quality_1080p_Broadcast_Date_112612.mp4')
    })
})
