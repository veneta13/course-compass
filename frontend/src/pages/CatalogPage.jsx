import {useMemo, useState} from 'react';
import {api, profileKey} from '../api/client';
import {useAsync} from '../lib/useAsync';
import {hasRecommendationInputs, useAppState} from '../state/AppState';
import {Link} from '../lib/router';
import {byWorkload, formatGrade, formatPercent, workloadLabel, WORKLOADS} from '../lib/format';
import {ErrorBox, Field, Loading, PageHead, Rating} from '../components/ui';

const PAGE_SIZE = 30;
// sort: null means "Best match" with a profile and "Name" without one
const DEFAULT_FILTERS = {type: 'all', language: 'all', group: 'all', workload: 'all', ects: 'all', sort: null};

const ECTS_RANGES = {
    small: (ects) => ects <= 5,
    medium: (ects) => ects >= 6 && ects <= 8,
    large: (ects) => ects >= 9,
};

const SORTERS = {
    name: (a, b) => a.course.course_name.localeCompare(b.course.course_name),
    match: (a, b) => (b.match ?? -1) - (a.match ?? -1),
    rating: (a, b) => (b.course.rating.average ?? 0) - (a.course.rating.average ?? 0),
    workload: (a, b) => byWorkload(a.course, b.course),
    passRate: (a, b) => (b.course.grade_summary.pass_rate ?? 0) - (a.course.grade_summary.pass_rate ?? 0),
};

function matchesSearch(course, query) {
    const searchable = [
        course.course_name,
        course.module_code,
        course.course_id,
        course.module_description,
        ...(course.topics || []),
        course.offering.lecturer,
    ].join(' ').toLowerCase();
    return searchable.includes(query);
}

const isAny = (filter) => filter === 'all';

function matchesFilters(course, filters) {
    return (isAny(filters.type) || course.course_type === filters.type)
        && (isAny(filters.language) || course.language === filters.language)
        && (isAny(filters.group) || course.degree_groups.includes(filters.group))
        && (isAny(filters.workload) || course.workload === filters.workload)
        // Courses without ECTS data drop out once this filter is used.
        && (isAny(filters.ects) || (course.ects != null && ECTS_RANGES[filters.ects](course.ects)));
}

const distinctSorted = (values) => [...new Set(values.filter(Boolean))].sort();

export default function CatalogPage() {
    const {profile} = useAppState();
    const {data: courses, error, loading, reload} = useAsync(() => api.listCourses(), []);
    const [query, setQuery] = useState('');
    const [filters, setFilters] = useState(DEFAULT_FILTERS);
    const [shownCount, setShownCount] = useState(PAGE_SIZE);
    const hasProfile = hasRecommendationInputs(profile);
    const sort = filters.sort ?? (hasProfile ? 'match' : 'name');

    // Match scores come from the recommender; the catalog itself works without a profile.
    const {data: recommendations} = useAsync(
        () => (hasProfile ? api.getRecommendations(profile) : Promise.resolve(null)),
        [hasProfile, profileKey(profile)],
    );

    const results = useMemo(() => {
        const matchById = Object.fromEntries((recommendations?.results || []).map((r) => [r.course.course_id, r.match]));
        const search = query.trim().toLowerCase();
        return (courses || [])
            .filter((course) => matchesSearch(course, search) && matchesFilters(course, filters))
            .map((course) => ({course, match: matchById[course.course_id] ?? null}))
            .sort(SORTERS[sort]);
    }, [courses, recommendations, query, filters, sort]);

    if (loading) return <Loading/>;
    if (error) return <ErrorBox error={error} onRetry={reload}/>;

    const filtered = query.trim() || Object.entries(filters).some(([key, value]) => key !== 'sort' && value !== 'all');
    const setFilter = (key) => (e) => {
        setFilters({...filters, [key]: e.target.value});
        setShownCount(PAGE_SIZE);
    };
    const clearFilters = () => {
        setFilters({...DEFAULT_FILTERS, sort: filters.sort});
        setQuery('');
    };

    return (
        <div>
            <PageHead
                title="Course catalog"
            />

            <div className="catalog-controls">
                <Field label="Search">
                    <input
                        type="search"
                        value={query}
                        onChange={(e) => {
                            setQuery(e.target.value);
                            setShownCount(PAGE_SIZE);
                        }}
                        placeholder="Search by name, module ID, topic or lecturer"
                        className="input"
                    />
                </Field>

                <div className="catalog-filters">
                    <FilterSelect label="Type" value={filters.type} onChange={setFilter('type')}>
                        <option value="all">All types</option>
                        {distinctSorted(courses.map((c) => c.course_type)).map((type) => <option
                            key={type}>{type}</option>)}
                    </FilterSelect>
                    <FilterSelect label="Language" value={filters.language} onChange={setFilter('language')}>
                        <option value="all">Any language</option>
                        {distinctSorted(courses.map((c) => c.language)).map((language) => <option
                            key={language}>{language}</option>)}
                    </FilterSelect>
                    <FilterSelect label="Module area" value={filters.group} onChange={setFilter('group')}>
                        <option value="all">All areas</option>
                        {distinctSorted(courses.flatMap((c) => c.degree_groups)).map((group) => <option
                            key={group}>{group}</option>)}
                    </FilterSelect>
                    <FilterSelect label="ECTS" value={filters.ects} onChange={setFilter('ects')}>
                        <option value="all">Any</option>
                        <option value="small">Up to 5</option>
                        <option value="medium">6 to 8</option>
                        <option value="large">9 or more</option>
                    </FilterSelect>
                    <FilterSelect label="Workload" value={filters.workload} onChange={setFilter('workload')}>
                        <option value="all">Any</option>
                        {WORKLOADS.map((level) => <option key={level} value={level}>{workloadLabel(level)}</option>)}
                    </FilterSelect>
                    <FilterSelect label="Sort by" value={sort} onChange={setFilter('sort')}>
                        {hasProfile && <option value="match">Best match</option>}
                        <option value="name">Name</option>
                        <option value="rating">Best rated</option>
                        <option value="passRate">Highest pass rate</option>
                        <option value="workload">Lowest workload</option>
                    </FilterSelect>
                </div>

                {filtered && (
                    <div className="catalog-count">
                        <span>{results.length} of {courses.length} courses</span>
                        <button type="button" onClick={clearFilters} className="link">Clear filters</button>
                    </div>
                )}
            </div>

            {results.length === 0 ? (
                <p className="empty">No courses match your search.</p>
            ) : (
                <div className="table-wrap">
                    <table className="table catalog-table">
                        <thead>
                        <tr>
                            <th>Course</th>
                            <th>Type</th>
                            <th className="num">ECTS</th>
                            <th>Language</th>
                            <th className="num">Pass rate</th>
                            <th className="num">Avg. grade</th>
                            <th>Workload</th>
                            <th className="num">Rating</th>
                        </tr>
                        </thead>
                        <tbody>
                        {results.slice(0, shownCount).map(({course}) => <CourseRow key={course.course_id}
                                                                                   course={course}/>)}
                        </tbody>
                    </table>
                </div>
            )}

            {results.length > shownCount && (
                <div className="catalog-more">
                    <button type="button" onClick={() => setShownCount((n) => n + PAGE_SIZE)}
                            className="btn btn--secondary">
                        Show more ({results.length - shownCount} left)
                    </button>
                </div>
            )}
        </div>
    );
}

function FilterSelect({label, value, onChange, children}) {
    return (
        <Field label={label}>
            <select value={value} onChange={onChange} className="input">
                {children}
            </select>
        </Field>
    );
}

function CourseRow({course}) {
    const {grade_summary: grades, rating} = course;
    return (
        <tr>
            <td className="catalog-table__name">
                <Link to={`/courses/${course.course_id}`} className="course-link">{course.course_name}</Link>
            </td>
            <td>{course.course_type || '—'}</td>
            <td className="num">{course.ects ?? '—'}</td>
            <td>{course.language || '—'}</td>
            <td className="num">{formatPercent(grades.pass_rate)}</td>
            <td className="num">{formatGrade(grades.average_grade)}</td>
            <td>{workloadLabel(course.workload)}</td>
            <td className="num nowrap">{rating.average == null ? '—' : <Rating value={rating.average}/>}</td>
        </tr>
    );
}
