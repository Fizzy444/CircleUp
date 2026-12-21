import type { ReactNode } from 'react';
import { Brand } from '../../components/brand';
import styles from './signup-form.module.css';

export function AuthLayout({ title, description, children }: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return <main className={styles.page}>
    <section className={styles.panel} aria-labelledby="auth-title">
      <Brand />
      <h1 id="auth-title">{title}</h1>
      {description && <p className={styles.description}>{description}</p>}
      {children}
    </section>
  </main>;
}
