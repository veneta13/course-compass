import {useAppState} from '../state/AppState';
import {Section} from './ui';

// Parts of the recommender's score. Workload and student ratings aren't part of
// it: too few courses have reviews (see DEFAULT_WEIGHTS in recommender/config.py).
const ASPECTS = [
    {
        term: 'interest',
        label: 'Your interests',
        description: 'How closely the course content matches the topics you wrote about.',
    },
    {
        term: 'format',
        label: 'Course format',
        description: 'Whether the course is taught and graded the way you like: projects or exams, '
            + 'how much math and programming. Counts once your text says what you prefer.',
    },
    {
        term: 'readiness',
        label: 'Fitting background',
        description: 'Whether you already know what the course expects, from your passed modules '
            + 'and skills. Counts once you add your transcript or skills.',
    },
    {
        term: 'grades',
        label: 'Good grades',
        description: 'How well students did in past exams: pass rate and average grade.',
    },
];

const LEVELS = [
    {level: 'not_important', label: 'Not important'},
    {level: 'normal', label: 'Normal'},
    {level: 'important', label: 'Important'},
    {level: 'top', label: 'Top priority'},
];

export default function PrioritiesCard() {
    const {profile, updateProfile} = useAppState();
    const priorities = profile.priorities || {};

    // "normal" is the default, so it isn't stored.
    const setLevel = (term, level) => {
        const others = Object.fromEntries(Object.entries(priorities).filter(([t]) => t !== term));
        updateProfile({priorities: level === 'normal' ? others : {...others, [term]: level}});
    };

    return (
        <Section title="What matters most?">
            <div className="stack">
                <p className="hint">Choose how much each part counts when we rank courses for you.</p>
                {ASPECTS.map(({term, label, description}) => {
                    const current = priorities[term] || 'normal';
                    const descriptionId = `priority-${term}-description`;
                    return (
                        <div key={term} className="priority-row" role="group" aria-label={label}
                             aria-describedby={descriptionId}>
                            <div className="priority-row__text">
                                <span className="priority-row__label">{label}</span>
                                <p id={descriptionId} className="hint">{description}</p>
                            </div>
                            <div className="toggle-row">
                                {LEVELS.map((option) => (
                                    <button
                                        key={option.level}
                                        type="button"
                                        onClick={() => setLevel(term, option.level)}
                                        data-active={current === option.level || undefined}
                                        aria-pressed={current === option.level}
                                        className="tab"
                                    >
                                        {option.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                    );
                })}
            </div>
        </Section>
    );
}
