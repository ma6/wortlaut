//! Reads transcripts made elsewhere (#18) as text: plain files as they are,
//! Word documents (.docx, e.g. a Google Docs export) from their XML.
//! Recognising the format happens in the frontend (src/lib/import/transcripts.ts).

use std::io::Read;
use std::path::Path;

use quick_xml::events::Event;
use serde::Serialize;

/// Larger files are no transcripts; also the limit for unpacked XML.
const MAX_BYTES: u64 = 20 * 1024 * 1024;

#[derive(Debug, thiserror::Error, Serialize, PartialEq)]
#[serde(tag = "code", content = "detail", rename_all = "camelCase")]
pub enum TextImportError {
    #[error("not found")]
    NotFound,
    #[error("too large")]
    TooLarge,
    #[error("unreadable: {0}")]
    Unreadable(String),
}

/// The text of a transcript file; .docx is unpacked, everything else read as UTF-8.
pub fn read(path: &Path) -> Result<String, TextImportError> {
    let meta = std::fs::metadata(path).map_err(|_| TextImportError::NotFound)?;
    if meta.len() > MAX_BYTES {
        return Err(TextImportError::TooLarge);
    }
    let bytes = std::fs::read(path).map_err(|e| TextImportError::Unreadable(e.to_string()))?;
    let is_docx = path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("docx"));
    if is_docx {
        docx_text(&bytes)
    } else {
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    }
}

/// Paragraphs of `word/document.xml` as lines; tabs and line breaks kept.
pub fn docx_text(bytes: &[u8]) -> Result<String, TextImportError> {
    let unreadable = |e: &dyn std::fmt::Display| TextImportError::Unreadable(e.to_string());
    let mut archive =
        zip::ZipArchive::new(std::io::Cursor::new(bytes)).map_err(|e| unreadable(&e))?;
    let file = archive
        .by_name("word/document.xml")
        .map_err(|e| unreadable(&e))?;
    if file.size() > MAX_BYTES {
        return Err(TextImportError::TooLarge);
    }
    let mut xml = String::new();
    // Read at most one byte more than allowed, in case the size lies.
    file.take(MAX_BYTES + 1)
        .read_to_string(&mut xml)
        .map_err(|e| unreadable(&e))?;
    if xml.len() as u64 > MAX_BYTES {
        return Err(TextImportError::TooLarge);
    }

    let mut reader = quick_xml::Reader::from_str(&xml);
    let mut out = String::new();
    let mut in_text = false;
    loop {
        match reader.read_event().map_err(|e| unreadable(&e))? {
            Event::Start(e) if e.local_name().as_ref() == "t" => in_text = true,
            Event::End(e) => match e.local_name().as_ref() {
                "t" => in_text = false,
                "p" => out.push('\n'),
                _ => {}
            },
            Event::Empty(e) => match e.local_name().as_ref() {
                "tab" => out.push('\t'),
                "br" | "cr" => out.push('\n'),
                "p" => out.push('\n'),
                _ => {}
            },
            Event::Text(t) if in_text => {
                out.push_str(&t.into_inner());
            }
            Event::GeneralRef(r) if in_text => {
                let name = r.into_inner();
                out.push_str(&reference(&name));
            }
            Event::Eof => break,
            _ => {}
        }
    }
    Ok(out)
}

/// "amp" → "&", "#252" or "#xFC" → "ü"; unknown references are dropped.
fn reference(name: &str) -> String {
    let code = if let Some(hex) = name.strip_prefix("#x").or_else(|| name.strip_prefix("#X")) {
        u32::from_str_radix(hex, 16).ok()
    } else if let Some(dec) = name.strip_prefix('#') {
        dec.parse().ok()
    } else {
        None
    };
    if let Some(c) = code.and_then(char::from_u32) {
        return c.to_string();
    }
    match name {
        "amp" => "&",
        "lt" => "<",
        "gt" => ">",
        "quot" => "\"",
        "apos" => "'",
        _ => "",
    }
    .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn docx(document: &str) -> Vec<u8> {
        let mut buffer = std::io::Cursor::new(Vec::new());
        {
            let mut zip = zip::ZipWriter::new(&mut buffer);
            let options = zip::write::SimpleFileOptions::default();
            zip.start_file("[Content_Types].xml", options).unwrap();
            zip.write_all(b"<Types/>").unwrap();
            zip.start_file("word/document.xml", options).unwrap();
            zip.write_all(document.as_bytes()).unwrap();
            zip.finish().unwrap();
        }
        buffer.into_inner()
    }

    #[test]
    fn reads_paragraphs_tabs_and_breaks() {
        let xml = r#"<?xml version="1.0"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:r><w:t>00:00:00</w:t></w:r></w:p>
<w:p><w:r><w:t xml:space="preserve">Anna M&#252;ller: </w:t></w:r><w:r><w:t>Hallo &amp; willkommen</w:t></w:r></w:p>
<w:p><w:r><w:t>Ben:</w:t><w:tab/><w:t>Hi</w:t><w:br/><w:t>zweite Zeile</w:t></w:r></w:p>
<w:p/>
</w:body></w:document>"#;
        assert_eq!(
            docx_text(&docx(xml)).unwrap(),
            "00:00:00\nAnna Müller: Hallo & willkommen\nBen:\tHi\nzweite Zeile\n\n"
        );
    }

    #[test]
    fn broken_files_are_unreadable() {
        assert!(matches!(
            docx_text(b"no zip at all"),
            Err(TextImportError::Unreadable(_))
        ));
        let mut buffer = std::io::Cursor::new(Vec::new());
        {
            let mut zip = zip::ZipWriter::new(&mut buffer);
            zip.start_file("other.xml", zip::write::SimpleFileOptions::default())
                .unwrap();
            zip.finish().unwrap();
        }
        assert!(matches!(
            docx_text(&buffer.into_inner()),
            Err(TextImportError::Unreadable(_))
        ));
    }

    #[test]
    fn reads_plain_files_and_refuses_large_ones() {
        let dir = std::env::temp_dir().join(format!("wortlaut-textimport-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let txt = dir.join("t.txt");
        std::fs::write(&txt, "Anna: Hallo").unwrap();
        assert_eq!(read(&txt).unwrap(), "Anna: Hallo");
        let big = dir.join("big.txt");
        let file = std::fs::File::create(&big).unwrap();
        file.set_len(MAX_BYTES + 1).unwrap();
        assert_eq!(read(&big), Err(TextImportError::TooLarge));
        assert_eq!(
            read(&dir.join("missing.txt")),
            Err(TextImportError::NotFound)
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
