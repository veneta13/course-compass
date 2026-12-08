import {useAppState} from '../state/AppState';
import {api, profileKey} from '../api/client';
import {useAsync} from '../lib/useAsync';
import {useDebounced} from '../lib/useDebounced';
import {Tag} from './ui';

function describeLearningStyle(style) {
    const handsOn = style.hands_on_average.toFixed(1);
    const written = style.written_average.toFixed(1);
    return style.prefers_hands_on
        ? `Better grades in project-based and seminar courses (avg ${handsOn}) than in written exams (avg ${written}).`
        : `Similar results in written exams (avg ${written}) and project or seminar courses (avg ${handsOn}).`;
}

function Group({title, children}) {
    return (
        <div className="insights__group">
            <h3 className="insights__title">{title}</h3>
            {children}
        </div>
    );
}

function Insights({insights, hasTranscript}) {
    const groups = [
        {title: 'Interested in', items: insights.interests},
        {title: 'Strong in', items: insights.strong},
        {title: 'Gaps to watch', items: insights.gaps},
        {title: 'Preferences', items: insights.constraints},
    ];
    return (
        <>
            {groups.filter(({items}) => items.length > 0).map(({title, items}) => (
                <Group key={title} title={title}>
                    <div className="tag-list">
                        {items.map((item) => <Tag key={item} tone="white">{item}</Tag>)}
                    </div>
                </Group>
            ))}
            {insights.learning_style && (
                <Group title="Learning style">
                    <p className="insights__text">{describeLearningStyle(insights.learning_style)}</p>
                </Group>
            )}
            {!hasTranscript && <p className="insights__text">Upload your transcript to see your strengths and gaps.</p>}
        </>
    );
}

const NO_INSIGHTS = {interests: [], constraints: [], strong: [], gaps: [], learning_style: null};

export default function ProfileInsightsCard() {
    const {profile} = useAppState();
    // Ask the backend (Profile builder) once typing pauses.
    const settledProfile = useDebounced(profile);
    const {data, error} = useAsync(() => api.getProfileInsights(settledProfile), [profileKey(settledProfile)]);
    const hasInputs = profile.interestText.trim().length > 0 || profile.completedCourses.length > 0 || profile.skills.length > 0;

    let body;
    if (!hasInputs) {
        body = (
            <p className="insights__text">
                Describe your interests or upload your transcript, and we will show what we picked up here.
            </p>
        );
    } else if (error) {
        body = <p className="insights__text">{error.message}</p>;
    } else {
        body = <Insights insights={data || NO_INSIGHTS} hasTranscript={profile.completedCourses.length > 0}/>;
    }

    return (
        <div className="panel insights" aria-live="polite">
            <h2 className="caps">What we understood so far</h2>
            {body}
        </div>
    );
}
