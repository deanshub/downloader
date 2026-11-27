import fs from 'fs/promises'
import path from 'path'

const downloadDir = process.env.DOWNLOAD_DIR ?? process.cwd()

export async function downloadFile(url: string, filename: string) {
    const destination = path.join(downloadDir, filename)
    const parsed = new URL(url)

    // A local Bot API server returns file:// links (with its own hostname as the
    // URL host) pointing at a path on the shared volume — copy it from disk
    if (parsed.protocol === 'file:') {
        await fs.copyFile(decodeURIComponent(parsed.pathname), destination)
        // copyFile keeps the source's mode; Bot API files are often root-only (600),
        // which leaves them unreadable for Jellyfin
        await fs.chmod(destination, 0o644)
        return
    }

    const response = await fetch(url)
    if (!response.ok) {
        throw new Error(`Download failed: ${response.status} ${response.statusText}`)
    }
    // Stream to disk instead of buffering the whole video in memory
    await Bun.write(destination, response)
}
