import {useState} from 'react';
import {useAppState} from '../state/AppState';
import {BackLink, ErrorBox, Field, Loading, PageHead, Section} from './ui';
import {api} from '../api/client';
import {useAsync} from '../lib/useAsync';
import {gradeTone, sumOf} from '../lib/format';
import {CURRENT_SEMESTER} from '../config';

const TEXT_FIELDS = [
    {key: 'firstName', label: 'First name'},
    {key: 'lastName', label: 'Last name'},
    {key: 'email', label: 'Email', type: 'email'},
    {key: 'degreeProgram', label: 'Degree program'},
    {key: 'specialization', label: 'Specialization'},
];

const SKILL_TONES = 5; // .skill[data-tone="0..4"] in profile.css

const byCourseId = (a, b) => a.course_id.localeCompare(b.course_id);

const parseGrade = (grade) => parseFloat(grade);

function averageGrade(courses) {
    const graded = courses.filter((c) => c.grade && !isNaN(parseGrade(c.grade)) && Number(c.ects) > 0);
    if (!graded.length) return '—';
    const weightedSum = graded.reduce((sum, c) => sum + parseGrade(c.grade) * Number(c.ects), 0);
    return (weightedSum / sumOf(graded, 'ects')).toFixed(1);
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
                <strong>Degree progress · {profile.degreeProgram}</strong>
                <span>{earnedEcts} of {degreeEcts} ECTS · {Math.max(0, degreeEcts - earnedEcts)} to go</span>
            </div>
            <div className="progress" role="progressbar" aria-valuenow={progressPercent} aria-valuemin={0} aria-valuemax={100}>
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

// Fields save as you type (the app state autosaves with a short delay).
function PersonalDetails() {
    const {profile, updateProfile} = useAppState();
    return (
        <Section title="Personal details">
            <div className="field-grid">
                {TEXT_FIELDS.map(({key, label, type = 'text'}) => (
                    <Field key={key} label={label}>
                        <input type={type} value={profile[key]} onChange={(e) => updateProfile({[key]: e.target.value})}
                               className="input"/>
                    </Field>
                ))}
                <Field label="Target ECTS per semester">
                    <input
                        type="number"
                        min="1"
                        max="45"
                        value={profile.targetEcts}
                        onChange={(e) => updateProfile({targetEcts: Math.max(1, Number(e.target.value) || 0)})}
                        className="input"
                    />
                </Field>
            </div>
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
            semester: CURRENT_SEMESTER.semester,
        });
        setCourseId('');
        setGrade('');
    };

    return (
        <form onSubmit={submit} className="form-row profile-form">
            <Field label="Course" className="field--wide">
                <select value={courseId} onChange={(e) => setCourseId(e.target.value)} className="input" required>
                    <option value="">Choose a course</option>
                    {choices.map((c) => <option key={c.course_id} value={c.course_id}>{c.course_id} {c.course_name}</option>)}
                </select>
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
                        {courses.map((course) => (
                            <tr key={course.id}>
                                <td className="nowrap">{course.id}</td>
                                <td>{course.name}</td>
                                <td className="nowrap">{course.semester}</td>
                                <td className="num">
                                    <span className="grade" data-tone={gradeTone(course.grade)}>{course.grade || '—'}</span>
                                </td>
                                <td className="num">
                                    <button type="button" onClick={() => removeCourse(course.id)} className="link link--small"
                                            aria-label={`Remove ${course.name}`}>
                                        Remove
                                    </button>
                                </td>
                            </tr>
                        ))}
                        </tbody>
                    </table>
                </div>
            ) : (
                <p className="hint">No completed courses yet. Add them below or upload your transcript on the start page.</p>
            )}
            <AddCourseForm completedIds={courses.map((c) => c.id)} onAdd={addCourse}/>
        </Section>
    );
}
