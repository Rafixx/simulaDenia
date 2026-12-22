# Panel de gestión de cursos (`/admin`)

Permite editar cursos, grupos y descripciones de sección sin tocar el repositorio.
Al publicar, una función de Netlify valida los datos y hace un commit de
`src/data/courses.json` en `master`; Netlify redespliega la web.

## Puesta en marcha (una sola vez)

1. **Token de GitHub.** En GitHub → Settings → Developer settings →
   Fine-grained tokens, crea uno limitado al repositorio `simulaDenia` con el
   permiso **Contents: Read and write**. Apunta la fecha de caducidad.
2. **Variables en Netlify.** Crea estas dos variables de entorno, marcadas como
   secretas y disponibles para Functions en producción:
   - `COURSES_GITHUB_TOKEN`: el token anterior.
   - `COURSES_ADMIN_PASSWORD`: la contraseña de la cuenta compartida.
3. **Despliega.** Las variables solo se aplican a los despliegues posteriores.

La contraseña no debe ser una palabra que aparezca en la web o en el repositorio
(`gestor`, `urgencias`, `simulacion`…): Netlify busca los valores secretos en el
código y, si los encuentra, cancela el despliegue. Mejor una frase corta con
números. No la escribas nunca en el repositorio, que es público.

Opcionales: `COURSES_GITHUB_REPO` (por defecto `Rafixx/simulaDenia`) y
`COURSES_GITHUB_BRANCH` (por defecto `master`).

## Uso

1. Entra en `/admin` con el usuario `gestor` y la contraseña del departamento.
   La sesión dura 12 horas.
2. Despliega la sección y el grupo. **Duplicar** copia un curso y deja vacíos la
   fecha y el enlace; **Quitar cursos pasados** limpia los ya celebrados.
3. Revisa con **Vista previa** y pulsa **Publicar cambios** una sola vez, al
   terminar: cada publicación es un despliegue y consume cuota de Netlify.

Los cursos se ordenan por fecha automáticamente. Los títulos de sección, las
imágenes y las secciones nuevas se siguen cambiando en el código.

## Mantenimiento

- **Deshacer una publicación:** `git revert` del commit
  `content: Actualizar cursos desde el panel`.
- **Cambiar la contraseña:** edita `COURSES_ADMIN_PASSWORD` en Netlify y vuelve a
  desplegar. Se cierran todas las sesiones abiertas.
- **"El permiso para publicar no funciona o ha caducado":** renueva el token,
  actualiza la variable en Netlify y vuelve a desplegar.
- **Antes de editar en local:** `git pull`, porque el panel escribe en `master`.
