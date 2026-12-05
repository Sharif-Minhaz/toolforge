/**
 * A minimal valid one-page PDF, written byte by byte, so the tests need no PDF
 * library and know exactly what is in the file.
 *
 * The cross-reference table is computed rather than typed, because a hand-typed
 * offset that is one byte out is a file some readers repair silently and others
 * refuse — and a fixture that only one reader accepts proves nothing. Poppler
 * (`pdfinfo`, `pdftotext`) opens this file cleanly, which is how it was checked.
 */
export function buildPlainPdf(text = "Hello Protect PDF"): Uint8Array {
    const encoder = new TextEncoder();
    const content = `BT /F1 24 Tf 40 100 Td (${text}) Tj ET`;
    const objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ];

    let body = "%PDF-1.7\n";
    const offsets: number[] = [];

    for (const [index, object] of objects.entries()) {
        offsets.push(body.length);
        body += `${index + 1} 0 obj\n${object}\nendobj\n`;
    }

    const xref = body.length;
    const rows = offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");

    body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${rows}`;
    body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

    return encoder.encode(body);
}
