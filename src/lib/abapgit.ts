/**
 * Zip exports of generated objects.
 *
 *  - plainZip:   every object as one source file.
 *  - abapGitZip: abapGit repository layout (.abapgit.xml + src/ with source + XML metadata)
 *                for classes, interfaces, programs and CDS views. Other object types
 *                (behaviour/service definitions, access controls, snippets) go to other/
 *                as plain source, because their abapGit metadata differs by release.
 *                Import with abapGit → "New Offline" → "Import zip".
 */
import JSZip from 'jszip';
import { AbapObject, FILE_EXT, fileStem } from './abapObjects';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const DESCRIPTION = 'Generated with Enterprise AI Hub';

const wrap = (serializer: string, values: string) => `<?xml version="1.0" encoding="utf-8"?>
<abapGit version="v1.0.0" serializer="${serializer}" serializer_version="v1.0.0">
 <asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0">
  <asx:values>
${values}
  </asx:values>
 </asx:abap>
</abapGit>
`;

const DOT_ABAPGIT = `<?xml version="1.0" encoding="utf-8"?>
<asx:abap xmlns:asx="http://www.sap.com/abapxml" version="1.0">
 <asx:values>
  <DATA>
   <MASTER_LANGUAGE>E</MASTER_LANGUAGE>
   <STARTING_FOLDER>/src/</STARTING_FOLDER>
   <FOLDER_LOGIC>PREFIX</FOLDER_LOGIC>
   <IGNORE>
    <item>/.gitignore</item>
    <item>/LICENSE</item>
    <item>/README.md</item>
   </IGNORE>
  </DATA>
 </asx:values>
</asx:abap>
`;

function ddlsSourceType(src: string): string {
    if (/define\s+(root\s+)?view\s+entity\b[\s\S]*?\bas\s+projection\s+on\b/i.test(src)) return 'P';
    if (/define\s+abstract\s+entity/i.test(src)) return 'A';
    if (/define\s+custom\s+entity/i.test(src)) return 'Q';
    if (/define\s+(root\s+)?view\s+entity/i.test(src)) return 'W';
    return 'V';
}

function metadataFor(o: AbapObject): string | null {
    const name = esc(o.name.toUpperCase());
    switch (o.type) {
        case 'CLAS':
            return wrap('LCL_OBJECT_CLAS', `   <VSEOCLASS>
    <CLSNAME>${name}</CLSNAME>
    <LANGU>E</LANGU>
    <DESCRIPT>${DESCRIPTION}</DESCRIPT>
    <STATE>1</STATE>
    <CLSCCINCL>X</CLSCCINCL>
    <FIXPT>X</FIXPT>
    <UNICODE>X</UNICODE>
   </VSEOCLASS>`);
        case 'INTF':
            return wrap('LCL_OBJECT_INTF', `   <VSEOINTERF>
    <CLSNAME>${name}</CLSNAME>
    <LANGU>E</LANGU>
    <DESCRIPT>${DESCRIPTION}</DESCRIPT>
    <EXPOSURE>2</EXPOSURE>
    <STATE>1</STATE>
    <UNICODE>X</UNICODE>
   </VSEOINTERF>`);
        case 'PROG':
            return wrap('LCL_OBJECT_PROG', `   <PROGDIR>
    <NAME>${name}</NAME>
    <SUBC>1</SUBC>
    <RLOAD>E</RLOAD>
    <FIXPT>X</FIXPT>
    <UCCHECK>X</UCCHECK>
   </PROGDIR>
   <TPOOL>
    <item>
     <ID>R</ID>
     <ENTRY>${DESCRIPTION}</ENTRY>
     <LENGTH>${DESCRIPTION.length}</LENGTH>
    </item>
   </TPOOL>`);
        case 'DDLS':
            return wrap('LCL_OBJECT_DDLS', `   <DDLS>
    <DDLNAME>${name}</DDLNAME>
    <DDLANGUAGE>E</DDLANGUAGE>
    <DDTEXT>${DESCRIPTION}</DDTEXT>
    <SOURCE_TYPE>${ddlsSourceType(o.source)}</SOURCE_TYPE>
   </DDLS>`);
        default:
            return null;
    }
}

const download = (blob: Blob, fileName: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export function downloadText(text: string, fileName: string) {
    download(new Blob([text], { type: 'text/plain;charset=utf-8' }), fileName);
}

export const fileNameFor = (o: AbapObject) => `${fileStem(o.name)}.${FILE_EXT[o.type]}`;

export function plainZip(objects: AbapObject[]): JSZip {
    const zip = new JSZip();
    for (const o of objects) zip.file(fileNameFor(o), o.source + '\n');
    return zip;
}

export async function buildPlainZip(objects: AbapObject[]): Promise<Blob> {
    return plainZip(objects).generateAsync({ type: 'blob' });
}

export function abapGitZip(objects: AbapObject[]): { zip: JSZip; skipped: string[] } {
    const zip = new JSZip();
    zip.file('.abapgit.xml', DOT_ABAPGIT);
    zip.file('src/package.devc.xml', wrap('LCL_OBJECT_DEVC', `   <DEVC>
    <CTEXT>${DESCRIPTION}</CTEXT>
   </DEVC>`));
    const skipped: string[] = [];
    for (const o of objects) {
        const meta = metadataFor(o);
        if (meta) {
            zip.file(`src/${fileNameFor(o)}`, o.source + '\n');
            zip.file(`src/${fileStem(o.name)}.${o.type.toLowerCase()}.xml`, meta);
        } else {
            skipped.push(o.name);
            zip.file(`other/${fileNameFor(o)}`, o.source + '\n');
        }
    }
    if (skipped.length) {
        zip.file('other/README.txt',
            'These objects are not in abapGit format (behaviour/service definitions, access controls or snippets).\n' +
            'Create them in ADT and paste the source:\n' + skipped.map(s => `- ${s}`).join('\n') + '\n');
    }
    return { zip, skipped };
}

export async function buildAbapGitZip(objects: AbapObject[]): Promise<{ blob: Blob; skipped: string[] }> {
    const { zip, skipped } = abapGitZip(objects);
    return { blob: await zip.generateAsync({ type: 'blob' }), skipped };
}

export async function downloadPlainZip(objects: AbapObject[], base = 'abap-objects') {
    download(await buildPlainZip(objects), `${base}.zip`);
}

export async function downloadAbapGitZip(objects: AbapObject[], base = 'abapgit-objects') {
    const { blob, skipped } = await buildAbapGitZip(objects);
    download(blob, `${base}.zip`);
    return skipped;
}
