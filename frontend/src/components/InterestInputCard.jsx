import {useAppState} from '../state/AppState';
import {Field, Section} from './ui';

const QUICK_TAGS = [
    'Hands-on projects',
    'Low workload',
    'Taught in English',
    'Industry relevance',
    'Research-oriented',
    'Seminar format',
];

function containsTag(text, tag) {
    return text.toLowerCase().includes(tag.toLowerCase());
}

function addTag(text, tag) {
    const trimmed = text.trim();
    if (!trimmed) return tag;
    return `${trimmed}${trimmed.endsWith('.') ? ' ' : '. '}Looking for ${tag.toLowerCase()}.`;
}

function removeTag(text, tag) {
    const tagPhrase = new RegExp(`(^|\\s|\\.\\s*)?(Looking for )?${tag}[.,]?`, 'gi');
    return text.replace(tagPhrase, '').trim();
}

export default function InterestInputCard() {
    const {profile, updateProfile} = useAppState();
    const text = profile.interestText;
    const setText = (interestText) => updateProfile({interestText});
    const toggleTag = (tag) => setText(containsTag(text, tag) ? removeTag(text, tag) : addTag(text, tag));

    return (
        <Section title="Interests">
            <div className="stack">
                <Field label="What are you interested in?">
                    <textarea
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        rows={5}
                        placeholder="Topics, career goals or constraints, e.g. practical machine learning with a moderate workload"
                        className="input"
                    />
                </Field>
                <div className="toggle-row">
                    <span className="toggle-row__label">Quick add:</span>
                    {QUICK_TAGS.map((tag) => {
                        const selected = containsTag(text, tag);
                        return (
                            <button key={tag} type="button" onClick={() => toggleTag(tag)}
                                    data-active={selected || undefined} aria-pressed={selected} className="chip">
                                {selected ? '✓' : '+'} {tag}
                            </button>
                        );
                    })}
                </div>
            </div>
        </Section>
    );
}
