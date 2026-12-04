import {Check, Compass, Plus, X} from 'lucide-react';
import {useAppState} from '../state/AppState';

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
    const tagPhrase = new RegExp(`(^|\\s|\\.\\s*)?(Looking for )?${tag}(\\.|,)?`, 'gi');
    return text.replace(tagPhrase, '').trim();
}

export default function InterestInputCard() {
    const {profile, updateProfile} = useAppState();
    const text = profile.interestText;
    const setText = (interestText) => updateProfile({interestText});
    const toggleTag = (tag) => setText(containsTag(text, tag) ? removeTag(text, tag) : addTag(text, tag));

    return (
        <section className="card">
            <div className="flex items-center justify-between mb-4">
                <h2 className="section-title">What are you interested in?</h2>
                <div className="flex items-center gap-3">
                    {text && (
                        <button type="button" onClick={() => setText('')} className="btn-sm btn-ghost">
                            <X className="size-3.5"/>
                            Clear
                        </button>
                    )}
                    <span className="text-xs font-medium text-slate-400 hidden sm:flex items-center gap-1">
                        <Compass className="size-3.5 text-blue-500"/>
                        Natural Language Query
                    </span>
                </div>
            </div>

            <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={4}
                placeholder="Describe your interests, career goals, target topics, or scheduling constraints (e.g., 'Looking for practical machine learning and distributed systems with moderate workload')..."
                className="input resize-none placeholder:text-slate-400"
            />

            <div className="mt-4 flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-500 mr-1">Quick add:</span>
                {QUICK_TAGS.map((tag) => {
                    const selected = containsTag(text, tag);
                    return (
                        <button key={tag} type="button" onClick={() => toggleTag(tag)}
                                data-active={selected || undefined} className="chip">
                            {selected ? <Check className="size-3"/> : <Plus className="size-3 text-slate-400"/>}
                            {tag}
                        </button>
                    );
                })}
            </div>
        </section>
    );
}
