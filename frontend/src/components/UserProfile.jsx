import {useState} from 'react';
import {useAppState} from '../state/AppState';
import {BackLink, ErrorBox, Field, Loading, PageHead, Section} from './ui';
import {api} from '../api/client';
import {useAsync} from '../lib/useAsync';
import {formatSemester, gradeTone, recentSemesters, sumOf} from '../lib/format';
import {Link} from '../lib/router';
import {CURRENT_SEMESTER} from '../config';

const DETAIL_FIELDS = [
    {key: 'firstName', label: 'First name'},
    {key: 'lastName', label: 'Last name'},
    {key: 'email', label: 'Email', type: 'email'},
    {key: 'githubUser', label: 'GitHub username'},
    {key: 'degreeProgram', label: 'Degree program'},
    {key: 'specialization', label: 'Specialization'},
    {key: 'targetGraduation', label: 'Target graduation'},
    {key: 'targetEcts', label: 'Target ECTS per semester', type: 'number'},
];

const SKILL_TONES = 5; // .skill[data-tone="0..4"] in profile.css

const byCourseId = (a, b) => a.course_id.localeCompare(b.course_id);

const parseGrade = (grade) => parseFloat(grade);

const SEMESTERS = recentSemesters(CURRENT_SEMESTER.semester);

function SemesterSelect({value, onChange, className = 'input', ...props}) {
    const options = value && !SEMESTERS.includes(value) ? [value, ...SEMESTERS] : SEMESTERS;
    return (
        <select value={value || ''} onChange={(e) => onChange(e.target.value)} className={className} {...props}>
            <option value="">Not set</option>
            {options.map((code) => <option key={code} value={code}>{formatSemester(code)}</option>)}
        </select>
    );
}

const isCatalogId = (id) => /^\d+$/.test(id);

function averageGrade(courses) {
    const graded = courses.filter((c) => c.grade && !isNaN(parseGrade(c.grade)) && Number(c.ects) > 0);
    if (!graded.length) return '—';
    const weightedSum = graded.reduce((sum, c) => sum + parseGrade(c.grade) * Number(c.ects), 0);
    return (weightedSum / sumOf(graded, 'ects')).toFixed(1);
}

async function getGithubLanguages(githubUser) {
    if (!githubUser) return;
    const response = await fetch("https://api.github.com/users/" + githubUser +"/repos", {
        method: "GET",
        headers: {
            Accept: "application/vnd.github+json"
        }
    });

    if (!response.ok) {
        throw new Error(`GitHub API error: ${response.status}`);
    }

    const repositories = await response.json();

    return new Set(
        repositories
            .filter((repo) => !repo.private)
            .map((repo) => repo.language)
            .filter(Boolean) // null for no languages
    );
}

export default function UserProfile() {
    return (
        <div>
            <BackLink to="/">Back to course finder</BackLink>
            <PageHead title="Your profile"/>
            <ProgressSummary/>
            <PersonalDetails/>
            <Skills/>
            <CompletedCourses/>
        </div>
    );
}

function ProgressSummary() {
    const {profile} = useAppState();
    const earnedEcts = sumOf(profile.completedCourses, 'ects');
    const degreeEcts = profile.degreeEcts || 120;
    const progressPercent = Math.min(100, Math.round((earnedEcts / degreeEcts) * 100));

    return (
        <div className="profile-progress">
            <p className="profile-facts">
                <span><strong>{earnedEcts}</strong> ECTS completed</span>
                <span>Average grade <strong>{averageGrade(profile.completedCourses)}</strong></span>
                {profile.targetGraduation && <span>Target graduation <strong>{profile.targetGraduation}</strong></span>}
            </p>
            <div className="profile-progress__head">
                <strong>Degree progress: {profile.degreeProgram}</strong>
                <span>{earnedEcts} of {degreeEcts} ECTS, {Math.max(0, degreeEcts - earnedEcts)} to go</span>
            </div>
            <div className="progress" role="progressbar" aria-valuenow={progressPercent} aria-valuemin={0}
                 aria-valuemax={100}>
                {/* Width depends on the data, so it is set inline. */}
                <div className="progress__fill" style={{width: `${progressPercent}%`}}/>
            </div>
            <div className="progress__scale">
                <span>0</span>
                <span>{progressPercent}%</span>
                <span>{degreeEcts} ECTS</span>
            </div>
        </div>
    );
}

function PersonalDetails() {
    const {profile, updateProfile} = useAppState();
    const [draft, setDraft] = useState(null); // null while not editing
    const editing = draft !== null;
    const update = (patch) => setDraft({...draft, ...patch});
    const targetEctsValid = Number(draft?.targetEcts) >= 1 && Number(draft?.targetEcts) <= 45;

    const startEditing = () => setDraft(Object.fromEntries(DETAIL_FIELDS.map(({key}) => [key, profile[key] ?? ''])));
    const save = (e) => {
        e.preventDefault();
        if (!targetEctsValid) return;
        const trimmed = Object.fromEntries(DETAIL_FIELDS.map(({key}) => [key, String(draft[key]).trim()]));
        updateProfile({...trimmed, targetEcts: Number(draft.targetEcts)});
        if (trimmed.githubUser !== profile.githubUser) {
            getGithubLanguages(trimmed.githubUser)
                .then((githubLanguages) => {
                    if (!githubLanguages?.size) return;
                    const {skills} = profile;
                    const listed = new Set(skills.map((s) => s.name.toLowerCase()));
                    const added = [...githubLanguages]
                        .filter((name) => !listed.has(name.toLowerCase()))
                        .map((name) => ({name, level: 'Intermediate', source: null}));
                    if (added.length) updateProfile({skills: [...skills, ...added]});
                })
                .catch((err) => console.warn('Could not load GitHub languages:', err));
        }
        setDraft(null);
    };

    if (!editing) {
        return (
            <Section title="Personal details">
                <dl className="details">
                    {DETAIL_FIELDS.map(({key, label}) => (
                        <div key={key}>
                            <dt>{label}</dt>
                            <dd>{profile[key] === '' || profile[key] == null ? '—' : profile[key]}</dd>
                        </div>
                    ))}
                </dl>
                <button type="button" onClick={startEditing} className="btn btn--secondary details__edit">
                    Edit details
                </button>
            </Section>
        );
    }

    return (
        <Section title="Personal details">
            <form onSubmit={save} className="stack">
                <div className="field-grid">
                    {DETAIL_FIELDS.map(({key, label, type = 'text'}) => (
                        <Field key={key} label={label}>
                            <input
                                type={type}
                                value={draft[key]}
                                onChange={(e) => update({[key]: e.target.value})}
                                className="input"
                                {...(type === 'number' ? {min: 1, max: 45} : {})}
                            />
                        </Field>
                    ))}
                </div>
                {!targetEctsValid && <p className="error-text">Target ECTS must be between 1 and 45.</p>}
                <div className="button-row">
                    <button type="submit" disabled={!targetEctsValid} className="btn btn--primary">Save changes</button>
                    <button type="button" onClick={() => setDraft(null)} className="link">Cancel</button>
                </div>
            </form>
        </Section>
    );
}

function Skills() {
    const {profile, updateProfile} = useAppState();
    const {skills} = profile;
    const [newSkill, setNewSkill] = useState('');

    const addSkill = (e) => {
        e.preventDefault();
        const name = newSkill.trim();
        const alreadyListed = skills.some((s) => s.name.toLowerCase() === name.toLowerCase());
        if (!name || alreadyListed) return;
        updateProfile({skills: [...skills, {name, level: 'Intermediate'}]});
        setNewSkill('');
    };
    const removeSkill = (name) => updateProfile({skills: skills.filter((s) => s.name !== name)});

    return (
        <Section title="Skills">
            <div className="stack">
                {skills.length > 0 ? (
                    <div className="tag-list">
                        {skills.map((skill, i) => (
                            <span key={skill.name} className="tag tag--lg skill" data-tone={i % SKILL_TONES}>
                                {skill.name}
                                <button type="button" onClick={() => removeSkill(skill.name)} className="tag__remove"
                                        aria-label={`Remove ${skill.name}`}>
                                    ×
                                </button>
                            </span>
                        ))}
                    </div>
                ) : (
                    <p className="hint">No skills listed yet. Add programming languages, tools or domain knowledge.</p>
                )}
                <form onSubmit={addSkill} className="form-row profile-form">
                    <Field label="Add a skill">
                        <input
                            type="text"
                            value={newSkill}
                            onChange={(e) => setNewSkill(e.target.value)}
                            placeholder="e.g. PyTorch, Rust"
                            className="input"
                        />
                    </Field>
                    <button type="submit" disabled={!newSkill.trim()} className="btn btn--primary">Add skill</button>
                </form>
            </div>
        </Section>
    );
}

function AddCourseForm({completedIds, onAdd}) {
    const {data: courses, error, loading, reload} = useAsync(() => api.listCourses(), []);
    const [courseId, setCourseId] = useState('');
    const [grade, setGrade] = useState('');
    const [semester, setSemester] = useState(CURRENT_SEMESTER.semester);

    if (loading) return <Loading label="Loading courses…"/>;
    if (error) return <ErrorBox error={error} onRetry={reload}/>;

    const choices = courses.filter((c) => !completedIds.includes(c.course_id)).sort(byCourseId);

    const submit = (e) => {
        e.preventDefault();
        const course = choices.find((c) => c.course_id === courseId);
        if (!course) return;
        onAdd({
            id: course.course_id,
            name: course.course_name,
            ects: course.ects,
            type: course.course_type,
            grade: grade.trim(),
            semester: semester || undefined,
        });
        setCourseId('');
        setGrade('');
    };

    return (
        <form onSubmit={submit} className="form-row profile-form">
            <Field label="Course" className="field--wide">
                <select value={courseId} onChange={(e) => setCourseId(e.target.value)} className="input" required>
                    <option value="">Choose a course</option>
                    {choices.map((c) => <option key={c.course_id}
                                                value={c.course_id}>{c.course_id} {c.course_name}</option>)}
                </select>
            </Field>
            <Field label="Semester taken">
                <SemesterSelect value={semester} onChange={setSemester}/>
            </Field>
            <Field label="Grade (optional)">
                <input type="number" min="1" max="5" step="0.1" value={grade}
                       onChange={(e) => setGrade(e.target.value)} className="input" placeholder="e.g. 1.3"/>
            </Field>
            <button type="submit" disabled={!courseId} className="btn btn--primary">Add course</button>
        </form>
    );
}

function CompletedCourses() {
    const {profile, updateProfile} = useAppState();
    const courses = profile.completedCourses;

    const addCourse = (course) => updateProfile({completedCourses: [...courses, course]});
    const removeCourse = (courseId) => updateProfile({completedCourses: courses.filter((c) => c.id !== courseId)});
    const setSemester = (courseId, semester) => updateProfile({
        completedCourses: courses.map((c) => (c.id === courseId ? {...c, semester: semester || undefined} : c)),
    });

    const moduleCodes = courses.map((c) => c.id).filter((id) => !isCatalogId(id)).sort();
    const {data: moduleCourses} = useAsync(() => api.findModuleCourses(moduleCodes), [moduleCodes.join(',')]);
    const coursePath = (id) => {
        const catalogId = isCatalogId(id) ? id : moduleCourses?.[id.toUpperCase()] || moduleCourses?.[id];
        return catalogId ? `/courses/${catalogId}` : null;
    };

    return (
        <Section title="Completed courses">
            {courses.length > 0 ? (
                <div className="table-wrap">
                    <table className="table completed-table">
                        <thead>
                        <tr>
                            <th>Module code</th>
                            <th>Course title</th>
                            <th>Semester</th>
                            <th className="num">Grade</th>
                            <th className="num">Action</th>
                        </tr>
                        </thead>
                        <tbody>
                        {courses.map((course) => {
                            const path = coursePath(course.id);
                            return (
                                <tr key={course.id}>
                                    <td className="nowrap">{course.id}</td>
                                    <td>
                                        {path
                                            ? <Link to={path} className="course-link">{course.name}</Link>
                                            : course.name}
                                    </td>
                                    <td className="nowrap">
                                        <SemesterSelect
                                            value={course.semester}
                                            onChange={(value) => setSemester(course.id, value)}
                                            className="input input--compact"
                                            aria-label={`Semester you took ${course.name}`}
                                        />
                                    </td>
                                    <td className="num">
                                        <span className="grade"
                                              data-tone={gradeTone(course.grade)}>{course.grade || '—'}</span>
                                    </td>
                                    <td className="num">
                                        <button type="button" onClick={() => removeCourse(course.id)}
                                                className="link link--small"
                                                aria-label={`Remove ${course.name}`}>
                                            Remove
                                        </button>
                                    </td>
                                </tr>
                            );
                        })}
                        </tbody>
                    </table>
                </div>
            ) : (
                <p className="hint">No completed courses yet. Add them below or upload your transcript on the start
                    page.</p>
            )}
            <AddCourseForm completedIds={courses.map((c) => c.id)} onAdd={addCourse}/>
        </Section>
    );
}
