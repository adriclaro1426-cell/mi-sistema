# Primera publicación en GitHub

## Preparar el commit

Elige el nombre del repositorio y comprueba la identidad que prefieres asociar al commit. Para mantener privado tu correo personal, puedes usar la dirección `noreply` que GitHub muestra en **Settings → Emails** y configurarla para este repositorio.

En PowerShell, desde la carpeta del proyecto:

```powershell
git init -b main
git status --short --ignored
git add -- .editorconfig .env.example .gitattributes .gitignore .node-version .github css docs js server test
git add -- CODE_OF_CONDUCT.md CONTRIBUTING.md LICENSE README.md SECURITY.md index.html package.json package-lock.json tailwind.config.cjs
git diff --cached --name-only
git diff --cached --check
```

Revisa la lista antes del commit. Debe incluir `.env.example`, las migraciones y las pruebas. Conserva `.env`, la base de caja, los respaldos, los reportes con datos reales, las dependencias instaladas y `css/app.css` en el equipo local. Si guardaste un respaldo o una exportación con otro nombre, llévalo fuera del proyecto o a `backups/` antes de preparar el commit.

```powershell
git commit -m "Publicación inicial de POS local"
```

## Subir a GitHub

1. Crea un repositorio **público** y vacío en GitHub. La copia local ya contiene el README, el archivo de exclusiones y la licencia MIT.
2. Sustituye `TU-CUENTA` y `TU-REPOSITORIO` por los identificadores que elegiste.

   ```powershell
   git remote add origin https://github.com/TU-CUENTA/TU-REPOSITORIO.git
   git push -u origin main
   ```

3. En **Actions**, comprueba que la primera ejecución de **Integración continua** pase en Windows y Ubuntu.
4. En **Settings**, activa los reportes privados de vulnerabilidades y las alertas de Dependabot. Confirma en **Security → Advisories** que se pueda abrir un reporte privado.

Referencias de GitHub: [publicar código existente](https://docs.github.com/en/migrations/importing-source-code/using-the-command-line-to-import-source-code/adding-locally-hosted-code-to-github) y [activar los reportes privados](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/configure-vulnerability-reporting/configure-for-a-repository).
