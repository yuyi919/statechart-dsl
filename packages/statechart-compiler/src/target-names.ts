// Public type aliases become bindings in an ES module.
export const reservedTypes: ReadonlySet<string> = new Set(
  `globalThis any await bigint boolean break case catch class const continue debugger default delete do
   else enum export extends false finally for function if implements import in instanceof
   interface let never new null number object package private protected public return static
   string super switch symbol this throw true try typeof undefined unknown var void while with yield`.split(
    /\s+/,
  ),
)
