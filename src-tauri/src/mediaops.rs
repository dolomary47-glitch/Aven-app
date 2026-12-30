//! Pure helpers for the on-disk media vault: magic-byte sniffing,
//! id validation, HTTP Range parsing for the `veyn-media` protocol,
//! and vault file naming. No I/O beyond reading the bytes handed in.

use crate::error::AvenError;

pub const MAX_IMAGE_BYTES: u64 = 10 * 1024 * 1024; // 10 MB
pub const MAX_VIDEO_BYTES: u64 = 25 * 1024 * 1024; // 25 MB

/// What the vault stores for one media item.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MediaKind {
    pub mime: &'static str,
    pub ext: &'static str,
    pub kind: &'static str, // "image" | "video"
}

/// Identify media type from magic bytes. Returns `None` for anything we
/// don't recognize — callers must reject rather than guess.
pub fn sniff_media(bytes: &[u8]) -> Option<MediaKind> {
    let k = |mime, ext, kind| Some(MediaKind { mime, ext, kind });
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return k("image/png", "png", "image");
    }
    if bytes.starts_with(b"\xff\xd8\xff") {
        return k("image/jpeg", "jpg", "image");
    }
    if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        return k("image/gif", "gif", "image");
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return k("image/webp", "webp", "image");
    }
    // ISO-BMFF: bytes 4..8 are "ftyp" — brand decides video vs image.
    if bytes.len() >= 12 && &bytes[4..8] == b"ftyp" {
        let brand = &bytes[8..12];
        return match brand {
            b"qt  " => k("video/quicktime", "mov", "video"),
            b"avif" | b"avis" | b"heic" | b"heix" | b"mif1" | b"msf1" => {
                k("image/avif", "avif", "image")
            }
            _ => k("video/mp4", "mp4", "video"),
        };
    }
    // EBML header → webm/mkv
    if bytes.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]) {
        return k("video/webm", "webm", "video");
    }
    // BMP
    if bytes.starts_with(b"BM") {
        return k("image/bmp", "bmp", "image");
    }
    None
}

/// Validate a client-supplied media id: `[A-Za-z0-9_-]`, 1..=96 chars.
/// Anything else is rejected so ids can never escape the vault dir.
pub fn valid_media_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 96
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// Vault filename for an id + extension (extension is vault-controlled,
/// never user input).
pub fn media_file_name(id: &str, ext: &str) -> String {
    format!("{id}.{ext}")
}

/// Parse an HTTP `Range: bytes=...` header against `total` length.
/// Returns inclusive `(start, end)` byte offsets, or `None` when the
/// header is absent/malformed/unsatisfiable.
pub fn parse_range_header(header: &str, total: u64) -> Option<(u64, u64)> {
    let spec = header.strip_prefix("bytes=")?.trim();
    if spec.contains(',') {
        return None; // multi-range not supported
    }
    let (a, b) = spec.split_once('-')?;
    let (start, end) = if a.is_empty() {
        // suffix range: last N bytes
        let n: u64 = b.parse().ok()?;
        if n == 0 || total == 0 {
            return None;
        }
        let n = n.min(total);
        (total - n, total - 1)
    } else {
        let s: u64 = a.parse().ok()?;
        let e: u64 = if b.is_empty() {
            total.saturating_sub(1)
        } else {
            b.parse::<u64>().ok()?.min(total.saturating_sub(1))
        };
        if s > e || s >= total {
            return None;
        }
        (s, e)
    };
    Some((start, end))
}

/// Enforce the per-kind size caps.
pub fn check_size(size: u64, kind: &str) -> Result<(), AvenError> {
    let (max, label) = match kind {
        "video" => (MAX_VIDEO_BYTES, "25 MB"),
        _ => (MAX_IMAGE_BYTES, "10 MB"),
    };
    if size > max {
        return Err(AvenError::InvalidInput(format!(
            "media exceeds the {label} {kind} limit ({size} bytes)"
        )));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sniffs_common_formats() {
        assert_eq!(sniff_media(b"\x89PNG\r\n\x1a\nrest").unwrap().ext, "png");
        assert_eq!(sniff_media(b"\xff\xd8\xff\xe0").unwrap().mime, "image/jpeg");
        assert_eq!(sniff_media(b"GIF89a").unwrap().kind, "image");
        let webp = b"RIFF\x00\x00\x00\x00WEBPVP8 ";
        assert_eq!(sniff_media(webp).unwrap().ext, "webp");
        let mp4 = b"\x00\x00\x00\x18ftypisom\x00\x00\x00\x00";
        assert_eq!(sniff_media(mp4).unwrap().kind, "video");
        let mov = b"\x00\x00\x00\x14ftypqt  \x00\x00\x00\x00";
        assert_eq!(sniff_media(mov).unwrap().ext, "mov");
        assert_eq!(
            sniff_media(&[0x1a, 0x45, 0xdf, 0xa3, 0, 0]).unwrap().ext,
            "webm"
        );
        assert!(sniff_media(b"plain text").is_none());
        assert!(sniff_media(b"").is_none());
    }

    #[test]
    fn validates_ids() {
        assert!(valid_media_id("med_abc-123"));
        assert!(!valid_media_id(""));
        assert!(!valid_media_id("../etc"));
        assert!(!valid_media_id("a/b"));
        assert!(!valid_media_id(&"x".repeat(97)));
    }

    #[test]
    fn parses_ranges() {
        assert_eq!(parse_range_header("bytes=0-99", 1000), Some((0, 99)));
        assert_eq!(parse_range_header("bytes=500-", 1000), Some((500, 999)));
        assert_eq!(parse_range_header("bytes=-100", 1000), Some((900, 999)));
        assert_eq!(parse_range_header("bytes=-5000", 1000), Some((0, 999)));
        assert_eq!(parse_range_header("bytes=2000-", 1000), None);
        assert_eq!(parse_range_header("bytes=5-2", 1000), None);
        assert_eq!(parse_range_header("items=0-9", 1000), None);
        assert_eq!(parse_range_header("bytes=0-1,5-6", 1000), None);
    }

    #[test]
    fn enforces_size_caps() {
        assert!(check_size(MAX_IMAGE_BYTES, "image").is_ok());
        assert!(check_size(MAX_IMAGE_BYTES + 1, "image").is_err());
        assert!(check_size(MAX_VIDEO_BYTES, "video").is_ok());
        assert!(check_size(MAX_VIDEO_BYTES + 1, "video").is_err());
    }
}
