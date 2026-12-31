import fs from "fs/promises";
import path from "path";
import { parse } from "@babel/parser";
import * as recast from "recast";
import { namedTypes as n, builders as b } from "ast-types";

const parser = {
  parse(source) {
    return parse(source, {
      sourceType: "module",
      plugins: ["typescript"],
    });
  },
};

export async function injectResourceIntoIndex({
  indexFilePath = path.resolve(process.cwd(), "index.ts"),
  table,
  resourceId,
  label,
  icon = "lucide:user",
}) {
  let code = await fs.readFile(indexFilePath, "utf-8");
  const ast = recast.parse(code, { parser });

  const resourceImportPath = `./resources/${table}.js`;
  let alreadyImported = false;

  recast.visit(ast, {
    visitImportDeclaration(path) {
      const { node } = path;
      if (
        n.ImportDeclaration.check(node) &&
        node.source.value === resourceImportPath
      ) {
        alreadyImported = true;
        return false;
      }
      this.traverse(path);
    },
  });

  if (alreadyImported) {
    console.warn(`⚠️ Resource already imported: ${table}`);
    return;
  }

  const usedNames = new Set();
  recast.visit(ast, {
    visitIdentifier(path) {
      usedNames.add(path.node.name);
      return false;
    },
  });
  const resourceVariable = getResourceVariableName(resourceId, usedNames);

  // Add import at top
  ast.program.body.unshift(
    b.importDeclaration(
      [b.importDefaultSpecifier(b.identifier(resourceVariable))],
      b.stringLiteral(resourceImportPath)
    )
  );

  // Find config object with `resources` and `menu`
  recast.visit(ast, {
    visitObjectExpression(path) {
      const node = path.node;

      const resourcesProp = node.properties.find(
        (p) =>
          n.ObjectProperty.check(p) &&
          n.Identifier.check(p.key) &&
          p.key.name === "resources" &&
          n.ArrayExpression.check(p.value)
      );

      if (resourcesProp) {
        resourcesProp.value.elements.push(b.identifier(resourceVariable));
      }

      const menuProp = node.properties.find(
        (p) =>
          n.ObjectProperty.check(p) &&
          n.Identifier.check(p.key) &&
          p.key.name === "menu" &&
          n.ArrayExpression.check(p.value)
      );

      if (menuProp) {
        const newItem = b.objectExpression([
          b.objectProperty(b.identifier("label"), b.stringLiteral(capitalizeWords(label))),
          b.objectProperty(b.identifier("icon"), b.stringLiteral(icon)),
          b.objectProperty(b.identifier("resourceId"), b.stringLiteral(resourceId)),
        ]);

        menuProp.value.elements.push(newItem);
      }

      return false; // Done
    },
  });

  const newCode = recast.print(ast, { 
    tabWidth: 2, 
    useTabs: false,
    trailingComma: true,
    wrapColumn: 1
  }).code;
  await fs.writeFile(indexFilePath, newCode, "utf-8");
  console.log(`✅ Injected resource "${resourceId}" into index`);
}

// table names may have dashes, spaces or a leading digit, and a-b and a_b must not get the same variable
function getResourceVariableName(resourceId, usedNames) {
  const name = `${resourceId.replace(/[^\p{ID_Continue}$]/gu, "_").replace(/^(?![\p{ID_Start}$_])/u, "_")}Resource`;
  let uniqueName = name;
  for (let i = 2; usedNames.has(uniqueName); i++) {
    uniqueName = `${name}${i}`;
  }
  return uniqueName;
}

function capitalizeWords(str) {
  return str
    .split(" ")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}
