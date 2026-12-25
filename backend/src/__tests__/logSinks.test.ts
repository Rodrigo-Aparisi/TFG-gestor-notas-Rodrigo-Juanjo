import fs from 'fs';
import path from 'path';
import ts from 'typescript';
const root = path.resolve(__dirname, '../../..');
const safe: Record<string, string[]> = {
  'backend/src/index.ts': [
    'result.rowCount',
    // Nombres de las variables de entorno que no valen, nunca sus valores.
    'invalid',
    'env.PORT',
    'uploadsDir',
    'env.NODE_ENV',
    'warning',
    'attempt',
    'reason',
  ],
  'backend/src/app.ts': ['req.method'],
  // La señal (SIGTERM o SIGINT) y los nombres fijos de las tareas que quedaban en curso.
  'backend/src/utils/shutdown.ts': ['signal', '[...pending]'],
  'backend/src/migrate.ts': ['line', 'describeMigrationFailure(error)'],
  'backend/src/routes/healthRoutes.ts': ['reason'],
  'backend/src/controllers/auth.controller.ts': ['userResponse.id', 'user.id', 'userId'],
  // Tipo limitado a reminder/password_reset, intentos numéricos y reintento booleano o null; sin datos privados.
  'backend/src/email/jobs.ts': ['job.kind', 'job.attempts', 'willRetry'],
  // Tipo de aviso (lista cerrada en la tabla), intentos y reintento; ni aparato, ni dirección, ni texto.
  'backend/src/push/jobs.ts': ['job.kind', 'job.attempts', 'willRetry'],
  // Identificador interno (UUID) de la serie que no se pudo avanzar; ni título ni persona.
  'backend/src/reminders/service.ts': ['series'],
  // Motivo de una lista cerrada en su tipo; ni persona, ni passkey, ni dirección.
  'backend/src/passkeys/service.ts': ['reason'],
  'backend/src/middleware/errorHandler.ts': ['error.statusCode'],
  'frontend/src/components/Notes/SharedNoteCard.tsx': ['apiError.response?.status'],
  'frontend/src/hooks/useTextEditor.ts': ['noteId'],
};
const helpers = new Set(['backend/src/config/logger.ts', 'frontend/src/utils/clientLogger.ts']);
function sources(dir: string): string[] {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(entry => {
    if (entry.name === '__tests__' || entry.name === 'setupTests.ts') {
      return [];
    }
    const file = `${dir}/${entry.name}`;
    return entry.isDirectory() ? sources(file) : /\.tsx?$/.test(file) ? [file] : [];
  });
}
it.each(['backend', 'frontend'])(
  'los sumideros de %s solo reciben categorías y metadatos permitidos',
  project => {
    const rejected: string[] = [];
    for (const file of sources(`${project}/src`)
      .filter(file => !helpers.has(file))
      .sort()) {
      const tree = ts.createSourceFile(
        file,
        fs.readFileSync(path.join(root, file), 'utf8'),
        ts.ScriptTarget.Latest,
        true
      );
      const allowed = (node: ts.Node): boolean => {
        if (
          ts.isStringLiteral(node) ||
          ts.isNoSubstitutionTemplateLiteral(node) ||
          ts.isNumericLiteral(node)
        ) {
          return true;
        }
        if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) {
          return true;
        }
        if ((safe[file] || []).includes(node.getText(tree))) {
          return true;
        }
        if (ts.isTemplateExpression(node)) {
          return node.templateSpans.every(span => allowed(span.expression));
        }
        if (ts.isObjectLiteralExpression(node)) {
          return node.properties.every(
            property => ts.isPropertyAssignment(property) && allowed(property.initializer)
          );
        }
        return false;
      };
      function visit(node: ts.Node): void {
        if (
          ts.isCallExpression(node) &&
          ts.isPropertyAccessExpression(node.expression) &&
          ['console', 'logger', 'log', 'clientLogger'].includes(
            node.expression.expression.getText(tree)
          )
        ) {
          if (!node.arguments.length || !node.arguments.every(allowed)) {
            const line = tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1;
            rejected.push(`${file}:${line}: ${node.getText(tree)}`);
          }
        }
        ts.forEachChild(node, visit);
      }
      visit(tree);
    }
    expect(rejected).toEqual([]);
  }
);
