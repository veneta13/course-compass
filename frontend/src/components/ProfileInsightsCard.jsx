import {Info} from 'lucide-react';
import {useAppState} from '../state/AppState';
import {api, profileKey} from '../api/client';
import {useAsync} from '../lib/useAsync';
import {useDebounced} from '../lib/useDebounced';

const PILL_TONES = {
    neutral: 'bg-slate-800 text-slate-200',
    gap: 'bg-amber-900/50 text-amber-100',
    preference: 'bg-slate-800 text-blue-200 border border-blue-500/30',
};

function Section({title, children}) {
    return (
        <div>
            <span className="caps-label block mb-2">{title}</span>
            {children}
        </div>
    );
}

function Pills({items, tone = 'neutral'}) {
    return (
        <div className="flex flex-wrap gap-2">
            {items.map((item) => (
                <span key={item}
                      className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-medium ${PILL_TONES[tone]}`}>
                    {item}
                </span>
            ))}
        </div>
    );
}

function describeLearningStyle(style) {
    const handsOn = style.hands_on_average.toFixed(1);
    const written = style.written_average.toFixed(1);
    return style.prefers_hands_on
        ? `Better grades in project-based and seminar courses (avg ${handsOn}) than in written exams (avg ${written}).`
        : `Similar results in written exams (avg ${written}) and project or seminar courses (avg ${handsOn}).`;
}

function Insights({insights, hasTranscript}) {
    const pillSections = [
        {title: 'Interested in', items: insights.interests},
        {title: 'Strong in', items: insights.strong},
        {title: 'Gaps to watch', items: insights.gaps, tone: 'gap'},
        {title: 'Preferences', items: insights.constraints, tone: 'preference'},
    ];
    return (
        <div className="space-y-4">
            {pillSections.filter(({items}) => items.length > 0).map(({title, items, tone}) => (
                <Section key={title} title={title}>
                    <Pills items={items} tone={tone}/>
                </Section>
            ))}
            {insights.learning_style && (
                <Section title="Learning style">
                    <p className="text-xs text-slate-300 leading-relaxed">{describeLearningStyle(insights.learning_style)}</p>
                </Section>
            )}
            {!hasTranscript && (
                <p className="text-xs text-slate-400 leading-relaxed">Upload your transcript to see your strengths and
                    gaps.</p>
            )}
        </div>
    );
}

const NO_INSIGHTS = {interests: [], constraints: [], strong: [], gaps: [], learning_style: null};

export default function ProfileInsightsCard() {
    const {profile} = useAppState();
    // Ask the backend (Profile builder) once typing pauses.
    const settledProfile = useDebounced(profile);
    const {data, error} = useAsync(() => api.getProfileInsights(settledProfile), [profileKey(settledProfile)]);
    const recommenderMissing = error?.status === 501;
    const hasInputs = profile.interestText.trim().length > 0 || profile.completedCourses.length > 0 || profile.skills.length > 0;

    let body;
    if (!hasInputs) {
        body = (
            <div className="py-6 px-4 rounded-xl bg-slate-900/60 border border-slate-800 text-center space-y-2">
                <Info className="size-6 text-slate-500 mx-auto"/>
                <p className="text-xs text-slate-400 max-w-xs mx-auto leading-relaxed">
                    Describe your interests or upload your transcript, and we will show what we picked up here.
                </p>
            </div>
        );
    } else if (recommenderMissing) {
        body = (
            <p className="text-xs text-slate-400 leading-relaxed">
                Your saved inputs will be analysed here once the recommender is connected to the server.
            </p>
        );
    } else {
        body = <Insights insights={data || NO_INSIGHTS} hasTranscript={profile.completedCourses.length > 0}/>;
    }

    return (
        <div className="card-dark">
            <div className="flex items-center justify-between mb-5">
                <h2 className="card-title">What we understood so far</h2>
                <span className={`size-2 rounded-full ${hasInputs ? 'bg-emerald-400' : 'bg-slate-500'}`} aria-hidden/>
            </div>
            {body}
        </div>
    );
}
