import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import { splitVerification, overallStatus } from '@/lib/verification';
import { extractObjects } from '@/lib/abapObjects';
import { abapGitZip, plainZip, fileNameFor } from '@/lib/abapgit';
import { matchCommands } from '@/lib/commands';

const CLASS_DEF = 'CLASS zcl_demo DEFINITION PUBLIC FINAL CREATE PUBLIC.\n  PUBLIC SECTION.\n    INTERFACES if_oo_adt_classrun.\nENDCLASS.';
const CLASS_IMPL = 'CLASS zcl_demo IMPLEMENTATION.\n  METHOD if_oo_adt_classrun~main.\n  ENDMETHOD.\nENDCLASS.';
const CDS = "@EndUserText.label: 'Travel'\ndefine root view entity ZI_Travel as select from /dmo/travel {\n  key travel_id as TravelId\n}";
const BDEF = 'managed implementation in class zbp_i_travel unique;\nstrict ( 2 );\ndefine behavior for ZI_Travel alias Travel\n{\n  create; update; delete;\n}';

const ANSWER = [
    'Here is the solution.',
    '```abap', CLASS_DEF, '```',
    '```abap', CLASS_IMPL, '```',
    '```abap', CDS, '```',
    '```abap', BDEF, '```',
    '```abap', "SELECT product FROM i_product INTO TABLE @DATA(lt).", '```',
    '```js', 'console.log(1)', '```',
    '',
    'Assumptions: none.',
].join('\n');

const FOOTER = '\n---\n**Verification**\n- ✅ **Compiled on the connected SAP system:** ZCL_DEMO: compiles\n' +
    '- ✅ **ABAP Cloud check:** no unreleased or deprecated objects found in the SAP released-API list (PCELatest)';
const FOOTER_FAIL = '\n---\n**Verification** — issues remained after all fix attempts\n' +
    '- ⚪ **Not compiled on SAP:** No SAP system connected. Connect an SAP system to have the code compiled before you see it.\n' +
    '- ❌ **SAP released-API list (PCELatest):** MARA\n\n**Remaining issues** (review before using this code)\n\n##### Objects\n- MARA is not released';

describe('verification footer', () => {
    it('splits body and chips', () => {
        const { body, verification } = splitVerification(ANSWER + FOOTER);
        expect(body).toBe(ANSWER);
        expect(verification?.items.map(i => [i.status, i.title])).toEqual([['pass', 'Compiles on SAP'], ['pass', 'Released APIs only']]);
        expect(verification?.exhausted).toBe(false);
        expect(overallStatus(verification)).toBe('pass');
    });
    it('reads failures and remaining issues', () => {
        const { verification } = splitVerification('x' + FOOTER_FAIL);
        expect(verification?.items.map(i => i.title)).toEqual(['Not compiled on SAP', 'Unreleased APIs']);
        expect(verification?.items.map(i => i.status)).toEqual(['unverified', 'fail']);
        expect(verification?.exhausted).toBe(true);
        expect(verification?.remaining).toMatch(/MARA is not released/);
    });
    it('leaves answers without a footer alone', () => {
        expect(splitVerification('hello --- **bold**')).toEqual({ body: 'hello --- **bold**', verification: null });
    });
});

describe('object extraction', () => {
    it('one tab per object; class definition and implementation merged; non-ABAP ignored', () => {
        const objs = extractObjects(ANSWER);
        expect(objs.map(o => [o.type, o.name])).toEqual([
            ['CLAS', 'ZCL_DEMO'], ['DDLS', 'ZI_TRAVEL'], ['BDEF', 'ZI_TRAVEL'], ['SNIPPET', 'Snippet 1'],
        ]);
        expect(objs[0].source).toContain('IMPLEMENTATION');
        expect(fileNameFor(objs[1])).toBe('zi_travel.ddls.asddls');
    });
});

describe('zip export', () => {
    it('abapGit layout for classes and CDS, other objects under other/', async () => {
        const built = abapGitZip(extractObjects(ANSWER));
        const skipped = built.skipped;
        const zip = await JSZip.loadAsync(await built.zip.generateAsync({ type: 'uint8array' }));
        const files = Object.keys(zip.files).filter(f => !zip.files[f].dir).sort();
        expect(files).toEqual([
            '.abapgit.xml', 'other/README.txt', 'other/snippet 1.abap', 'other/zi_travel.bdef.asbdef',
            'src/package.devc.xml', 'src/zcl_demo.clas.abap', 'src/zcl_demo.clas.xml', 'src/zi_travel.ddls.asddls', 'src/zi_travel.ddls.xml',
        ]);
        expect(skipped).toEqual(['ZI_TRAVEL', 'Snippet 1']);
        const ddlsXml = await zip.file('src/zi_travel.ddls.xml')!.async('string');
        expect(ddlsXml).toContain('<SOURCE_TYPE>W</SOURCE_TYPE>');
        const clasXml = await zip.file('src/zcl_demo.clas.xml')!.async('string');
        expect(clasXml).toContain('<CLSNAME>ZCL_DEMO</CLSNAME>');
    });
    it('plain zip has one file per object', async () => {
        const zip = await JSZip.loadAsync(await plainZip(extractObjects(ANSWER)).generateAsync({ type: 'uint8array' }));
        expect(Object.keys(zip.files).length).toBe(4);
    });
});

describe('slash commands', () => {
    it('matches by prefix and closes on a space', () => {
        expect(matchCommands('/re').map(c => c.cmd)).toContain('/review');
        expect(matchCommands('/review this')).toEqual([]);
        expect(matchCommands('hello')).toEqual([]);
    });
});
