import {useState} from 'react';
import {useAppState} from '../state/AppState';
import {Field, PageHead} from '../components/ui';
import {DEMO} from '../config';

const MODES = [
    {key: 'login', label: 'Log in'},
    {key: 'signup', label: 'Create account'},
];

const MIN_PASSWORD_LENGTH = 8;

export default function LoginPage() {
    const {logIn} = useAppState();
    const [mode, setMode] = useState('login');
    const [form, setForm] = useState({username: '', password: '', repeat: ''});
    const [status, setStatus] = useState({saving: false, error: null});
    const signingUp = mode === 'signup';
    const update = (patch) => setForm({...form, ...patch});

    const localError = signingUp && form.repeat && form.repeat !== form.password ? "The passwords don't match." : null;
    const valid = form.username.trim() && form.password
        && (!signingUp || (form.password.length >= MIN_PASSWORD_LENGTH && form.repeat === form.password));

    const switchMode = (key) => {
        setMode(key);
        setStatus({saving: false, error: null});
    };

    const submit = async (e) => {
        e.preventDefault();
        if (!valid) return;
        setStatus({saving: true, error: null});
        try {
            await logIn({username: form.username.trim(), password: form.password}, {signUp: signingUp});
        } catch (err) {
            setStatus({saving: false, error: err.message});
        }
    };

    return (
        <div className="login">
            <PageHead title={signingUp ? 'Create your account.' : 'Welcome back.'}/>

            <section className="login__panel">
                <div className="toggle-row login__modes" role="tablist">
                    {MODES.map(({key, label}) => (
                        <button
                            key={key}
                            type="button"
                            role="tab"
                            aria-selected={mode === key}
                            data-active={mode === key || undefined}
                            onClick={() => switchMode(key)}
                            className="tab"
                        >
                            {label}
                        </button>
                    ))}
                </div>

                <form onSubmit={submit} className="stack">
                    <Field label="Username">
                        <input
                            className="input"
                            value={form.username}
                            onChange={(e) => update({username: e.target.value})}
                            autoComplete="username"
                            autoFocus
                            required
                        />
                    </Field>
                    <Field label="Password">
                        <input
                            className="input"
                            type="password"
                            value={form.password}
                            onChange={(e) => update({password: e.target.value})}
                            autoComplete={signingUp ? 'new-password' : 'current-password'}
                            required
                        />
                    </Field>
                    {signingUp && (
                        <Field label="Repeat password">
                            <input
                                className="input"
                                type="password"
                                value={form.repeat}
                                onChange={(e) => update({repeat: e.target.value})}
                                autoComplete="new-password"
                                required
                            />
                        </Field>
                    )}
                    {signingUp && (
                        <p className="hint">
                            Usernames are 3 to 40 letters, digits, &apos;.&apos;, &apos;_&apos; or &apos;-&apos;.
                            Passwords need at
                            least {MIN_PASSWORD_LENGTH} characters.
                        </p>
                    )}

                    {(localError || status.error) &&
                        <p className="error-text" role="alert">{localError || status.error}</p>}

                    <div>
                        <button type="submit" disabled={!valid || status.saving} className="btn btn--primary btn--lg">
                            {status.saving ? 'One moment…' : signingUp ? 'Create account →' : 'Log in →'}
                        </button>
                    </div>

                    {DEMO &&
                        <p className="hint">Demo mode: any username and password log you in as the sample student.</p>}
                </form>
            </section>
        </div>
    );
}
