import {useState} from 'react';
import {api, profileKey} from '../api/client';
import {useAsync} from '../lib/useAsync';
import {useAppState} from '../state/AppState';
import {BackLink, ErrorBox, Loading, PageHead} from '../components/ui';
import RecommendationCard from '../components/RecommendationCard';
import {coursesClash} from '../lib/schedule';
import {byWorkload, plural, shortCourseName} from '../lib/format';

const MIN_MATCH = 55;
const MAX_SHOWN = 8;

const VIEWS = [
    {key: 'match', label: 'Best match', apply: (results) => results},
    {
        key: 'workload',
        label: 'Lowest workload',
        apply: (results) => [...results].sort((a, b) => byWorkload(a.course, b.course)),
    },
    {
        key: 'rating',
        label: 'Best rated',
        apply: (results) => [...results].sort((a, b) => (b.course.rating.average ?? 0) - (a.course.rating.average ?? 0)),
    },
    {
        key: 'project',
        label: 'Project-based only',
        apply: (results) => results.filter((r) => r.course.exam_style === 'project')
    },
];

export default function MatchesPage() {
    const {profile} = useAppState();
    const [viewKey, setViewKey] = useState('match');
    const {data, error, loading, reload} = useAsync(() => api.getRecommendations(profile), [profileKey(profile)]);

    if (loading && !data) return <Loading label="Matching courses to your profile…"/>;
    if (error) return <ErrorBox error={error} onRetry={reload}/>;

    const view = VIEWS.find((v) => v.key === viewKey);
    const visible = view.apply(data.results.filter((r) => r.match >= MIN_MATCH)).slice(0, MAX_SHOWN);
    const combination = data.combination;
    const combinationCourses = combination.course_ids.map((id) => data.results.find((r) => r.course.course_id === id).course);

    // A course outside the suggested combination that clashes with one inside it.
    const combinationClashFor = (course) => {
        if (combination.course_ids.includes(course.course_id)) return null;
        const clash = combinationCourses.find((c) => coursesClash(c, course));
        return clash ? `${shortCourseName(clash.course_name)} lecture` : null;
    };

    return (
        <div>
            <BackLink to="/">Edit your profile</BackLink>
            <PageHead
                title={`${visible.length} ${plural(visible.length, 'course')} worth your time`}
            />

            {combination.course_ids.length > 0 && <CombinationBanner combination={combination}/>}

            <div className="toggle-row matches-views" role="group" aria-label="Show">
                <span className="toggle-row__label">Show</span>
                {VIEWS.map((v) => (
                    <button
                        key={v.key}
                        type="button"
                        onClick={() => setViewKey(v.key)}
                        data-active={viewKey === v.key || undefined}
                        aria-pressed={viewKey === v.key}
                        className="tab"
                    >
                        {v.label}
                    </button>
                ))}
            </div>

            <ol className="rec-list">
                {visible.length === 0 && (
                    <li className="empty">No courses match this filter. Try another view or relax your constraints.</li>
                )}
                {visible.map((result, i) => (
                    <RecommendationCard
                        key={result.course.course_id}
                        rank={i + 1}
                        result={result}
                        clashWith={combinationClashFor(result.course)}
                    />
                ))}
            </ol>
        </div>
    );
}

function CombinationBanner({combination}) {
    const {plan, addToPlan} = useAppState();
    const allInPlan = combination.course_ids.every((id) => plan.includes(id));
    return (
        <section className="combo">
            <div className="combo__main">
                <div className="caps">Suggested combination</div>
                <div className="combo__title">{combination.title}</div>
            </div>
            <div className="combo__stat">
                <div className="combo__number">{combination.ects} / {combination.target_ects}</div>
                <div className="combo__label">ECTS of your target</div>
            </div>
            <div className="combo__stat">
                <div className="combo__number">{combination.clashes}</div>
                <div className="combo__label">timetable clashes</div>
            </div>
            <button
                type="button"
                disabled={allInPlan}
                onClick={() => addToPlan(combination.course_ids)}
                className="btn btn--inverse"
            >
                {allInPlan ? '✓ In your plan' : 'Add all to plan'}
            </button>
        </section>
    );
}
