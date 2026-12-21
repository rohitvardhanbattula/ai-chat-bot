import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { oneLight, vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism';
import { useAppearance, useCodeIsDark } from '@/lib/appearance';

/**
 * Syntax highlighting that follows Appearance (theme or the code-colour override)
 * and the code text size. The surrounding element provides the background (bg-code).
 */
export default function CodeHighlighter({ language, children, padding = '0.75rem 0' }: { language: string; children: string; padding?: string }) {
    const dark = useCodeIsDark();
    const { resolved } = useAppearance();
    // When the code colours differ from the theme, the code brings its own background.
    const background = dark && resolved === 'light' ? '#0F1724' : !dark && resolved !== 'light' ? '#F6F8FA' : 'transparent';
    const lang = language === 'cds' ? 'sql' : language || 'text';
    return (
        <SyntaxHighlighter
            language={lang}
            style={dark ? vscDarkPlus : oneLight}
            showLineNumbers
            customStyle={{ margin: 0, borderRadius: 0, background, fontSize: 'var(--code-size, 0.8rem)', lineHeight: '1.55', padding }}
            codeTagProps={{ style: { background: 'transparent', fontSize: 'inherit' } }}
            lineNumberStyle={{ color: background === 'transparent' ? 'hsl(var(--muted-foreground) / 0.6)' : dark ? '#5B6B82' : '#8A97A8', fontSize: '0.85em', minWidth: '2.75em' }}
        >
            {children}
        </SyntaxHighlighter>
    );
}
