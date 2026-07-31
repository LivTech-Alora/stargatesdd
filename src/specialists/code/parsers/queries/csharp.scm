; tree-sitter tags query for C# (tree-sitter-c-sharp).
; Convention: @definition.<kind> + @name; refs use @reference.* on the name node.

(method_declaration
  name: (identifier) @name) @definition.method

; Constructors share the class name. Indexing them as @definition.method
; collides with UNIQUE(path, name, source) and overwrites the class artifact
; (dogfood G2). Skip — ctor body refs still attach to the enclosing class.

(local_function_statement
  name: (identifier) @name) @definition.function

(class_declaration
  name: (identifier) @name) @definition.class

(interface_declaration
  name: (identifier) @name) @definition.interface

(struct_declaration
  name: (identifier) @name) @definition.struct

(enum_declaration
  name: (identifier) @name) @definition.enum

(record_declaration
  name: (identifier) @name) @definition.class

(property_declaration
  name: (identifier) @name) @definition.property

; Heritage (base class + interfaces share base_list)
(base_list (identifier) @reference.class)

; Calls / instantiation
(invocation_expression
  function: (identifier) @reference.call)

(invocation_expression
  function: (member_access_expression
    name: (identifier) @reference.call))

(object_creation_expression
  type: (identifier) @reference.call)

; Qualified types: new AloraBP.GenerateClaim_AloraPlus(...) — rightmost identifier
(object_creation_expression
  type: (qualified_name
    (identifier) @reference.call .))

(object_creation_expression
  type: (generic_name
    (identifier) @reference.call))
