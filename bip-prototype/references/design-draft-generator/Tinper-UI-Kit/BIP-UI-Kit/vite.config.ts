import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { existsSync } from "node:fs";

const standaloneBuild = process.env.BIP_STANDALONE_BUILD === "1";

const babelRuntimePrefix = "@babel/runtime-corejs3/";
const babelRuntimeVirtualPrefix = "\0bip-babel-runtime-corejs3:";
const pnpmVirtualPrefix = ".pnpm/";

function pnpmInternalPathResolver() {
  return {
    name: "bip-pnpm-internal-path-resolver",
    resolveId(source: string) {
      if (!source.startsWith(pnpmVirtualPrefix)) return null;
      const resolved = `${process.cwd()}/node_modules/${source}`;
      if (existsSync(resolved)) return resolved;
      if (existsSync(`${resolved}.js`)) return `${resolved}.js`;
      if (existsSync(`${resolved}.css`)) return `${resolved}.css`;
      return resolved;
    }
  };
}

function babelRuntimeCorejs3Shim() {
  return {
    name: "bip-babel-runtime-corejs3-shim",
    resolveId(source: string) {
      if (source.startsWith(babelRuntimePrefix)) {
        return `${babelRuntimeVirtualPrefix}${source.slice(babelRuntimePrefix.length)}`;
      }
      return null;
    },
    load(id: string) {
      if (!id.startsWith(babelRuntimeVirtualPrefix)) return null;
      const path = id.slice(babelRuntimeVirtualPrefix.length);
      const helper = helperModule(path);
      if (helper) return helper;
      if (path.startsWith("core-js-stable/instance/")) {
        const name = path.slice("core-js-stable/instance/".length).replace(/-([a-z])/g, (_, char) => char.toUpperCase());
        return `export default function instanceMethod(target){ return target == null ? undefined : target[${JSON.stringify(name)}]; }`;
      }
      const core = coreModule(path);
      if (core) return core;
      return "export default undefined;";
    }
  };
}

function tinperNextUiEsCompat() {
  return {
    name: "bip-tinper-next-ui-es-compat",
    enforce: "pre" as const,
    transform(code: string, id: string) {
      if (id.includes("@tinper/next-ui/es/wui-provider/src/cssVariables.js")) {
        return {
          code: code.replace(
            "const themeConfig = require('./../../wui-core/src/config/themeConfig');",
            "import themeConfig from './../../wui-core/src/config/themeConfig';"
          ),
          map: null
        };
      }

      if (id.includes("@tinper/next-ui/es/wui-tree/src/hooks/useExpandState.js")) {
        return {
          code: code
            .replace("import React from 'react';", "import React from 'react';\nimport TreeNode from '../TreeNode';")
            .replace("    const TreeNode = require('../TreeNode').default;\n", ""),
          map: null
        };
      }

      return null;
    }
  };
}

function coreModule(path: string) {
  const modules: Record<string, string> = {
    "core-js-stable/array/from": "Array.from",
    "core-js-stable/array/is-array": "Array.isArray",
    "core-js-stable/date/now": "Date.now",
    "core-js-stable/json/stringify": "JSON.stringify",
    "core-js-stable/map": "Map",
    "core-js-stable/number/is-nan": "Number.isNaN",
    "core-js-stable/object/assign": "Object.assign",
    "core-js-stable/object/create": "Object.create",
    "core-js-stable/object/define-properties": "Object.defineProperties",
    "core-js-stable/object/define-property": "Object.defineProperty",
    "core-js-stable/object/entries": "Object.entries",
    "core-js-stable/object/get-own-property-descriptor": "Object.getOwnPropertyDescriptor",
    "core-js-stable/object/get-own-property-descriptors": "Object.getOwnPropertyDescriptors",
    "core-js-stable/object/get-own-property-symbols": "Object.getOwnPropertySymbols",
    "core-js-stable/object/get-prototype-of": "Object.getPrototypeOf",
    "core-js-stable/object/keys": "Object.keys",
    "core-js-stable/object/set-prototype-of": "Object.setPrototypeOf",
    "core-js-stable/object/values": "Object.values",
    "core-js-stable/parse-float": "parseFloat",
    "core-js-stable/parse-int": "parseInt",
    "core-js-stable/promise": "Promise",
    "core-js-stable/reflect/construct": "Reflect.construct",
    "core-js-stable/set": "Set",
    "core-js-stable/set-interval": "setInterval",
    "core-js-stable/set-timeout": "setTimeout",
    "core-js-stable/symbol": "Symbol",
    "core-js-stable/url": "URL",
    "core-js-stable/string/ends-with": "String.prototype.endsWith",
    "core-js-stable/string/starts-with": "String.prototype.startsWith",
    "core-js-stable/string/includes": "String.prototype.includes",
    "core-js/get-iterator-method": "(value => value == null ? undefined : (value[Symbol.iterator] || value['@@iterator']))"
  };
  return modules[path] ? `export default ${modules[path]};` : "";
}

function helperModule(path: string) {
  const helpers: Record<string, string> = {
    "helpers/interopRequireDefault": "export default function _interopRequireDefault(obj){ return obj && obj.__esModule ? obj : { default: obj }; }",
    "helpers/typeof": "export default function _typeof(obj){ return typeof obj; }",
    "helpers/defineProperty": "export default function _defineProperty(obj,key,value){ key = key && key.__esModule ? key.default : key; if(key in obj){ Object.defineProperty(obj,key,{value:value,enumerable:true,configurable:true,writable:true}); } else { obj[key]=value; } return obj; }",
    "helpers/extends": "export default Object.assign;",
    "helpers/classCallCheck": "export default function _classCallCheck(instance,Constructor){ if(!(instance instanceof Constructor)){ throw new TypeError('Cannot call a class as a function'); } }",
    "helpers/createClass": "function defineProperties(target,props){ for(var i=0;i<props.length;i++){ var descriptor=props[i]; descriptor.enumerable=descriptor.enumerable||false; descriptor.configurable=true; if('value' in descriptor) descriptor.writable=true; Object.defineProperty(target,descriptor.key,descriptor); } } export default function _createClass(Constructor,protoProps,staticProps){ if(protoProps) defineProperties(Constructor.prototype,protoProps); if(staticProps) defineProperties(Constructor,staticProps); return Constructor; }",
    "helpers/getPrototypeOf": "export default function _getPrototypeOf(o){ return Object.setPrototypeOf ? Object.getPrototypeOf(o) : o.__proto__ || Object.getPrototypeOf(o); }",
    "helpers/inherits": "export default function _inherits(subClass,superClass){ if(typeof superClass !== 'function' && superClass !== null){ throw new TypeError('Super expression must either be null or a function'); } subClass.prototype = Object.create(superClass && superClass.prototype,{constructor:{value:subClass,writable:true,configurable:true}}); if(superClass) Object.setPrototypeOf ? Object.setPrototypeOf(subClass,superClass) : subClass.__proto__ = superClass; }",
    "helpers/possibleConstructorReturn": "export default function _possibleConstructorReturn(self,call){ if(call && (typeof call === 'object' || typeof call === 'function')) return call; if(self === void 0) throw new ReferenceError(\"this hasn't been initialised - super() hasn't been called\"); return self; }",
    "helpers/objectWithoutProperties": "export default function _objectWithoutProperties(source,excluded){ if(source == null) return {}; var target={}; var sourceKeys=Object.keys(source); for(var i=0;i<sourceKeys.length;i++){ var key=sourceKeys[i]; if(excluded.indexOf(key)>=0) continue; target[key]=source[key]; } return target; }",
    "helpers/slicedToArray": "export default function _slicedToArray(arr,i){ if(Array.isArray(arr)) return arr; if(arr && typeof arr[Symbol.iterator] === 'function'){ var out=[]; var n=0; for(var item of arr){ out.push(item); if(i && ++n === i) break; } return out; } return arr; }",
    "helpers/toConsumableArray": "export default function _toConsumableArray(arr){ return Array.isArray(arr) ? arr.slice() : Array.from(arr || []); }",
    "helpers/asyncToGenerator": "export default function _asyncToGenerator(fn){ return function(){ var self=this,args=arguments; return new Promise(function(resolve,reject){ var gen=fn.apply(self,args); function step(key,arg){ var info,value; try{ info=gen[key](arg); value=info.value; }catch(error){ reject(error); return; } if(info.done){ resolve(value); } else { Promise.resolve(value).then(function(value){ step('next',value); },function(err){ step('throw',err); }); } } step('next'); }); }; }",
    "helpers/readOnlyError": "export default function _readOnlyError(name){ throw new TypeError('\"' + name + '\" is read-only'); }"
  };
  return helpers[path] || "";
}

export default defineConfig({
  base: "./",
  resolve: {
    preserveSymlinks: true,
    dedupe: ["react", "react-dom", "@tinper/next-ui"],
    alias: [
      { find: /^react$/, replacement: `${process.cwd()}/node_modules/react/index.js` },
      { find: /^react-dom$/, replacement: `${process.cwd()}/node_modules/react-dom/index.js` },
      { find: /^react-dom\/client$/, replacement: `${process.cwd()}/node_modules/react-dom/client.js` },
      { find: "@tinper/moment-ethiopia", replacement: `${process.cwd()}/node_modules/@tinper/moment-ethiopia/index.js` }
    ]
  },
  build: {
    rollupOptions: {
      treeshake: true,
      output: standaloneBuild ? { inlineDynamicImports: true } : undefined
    }
  },
  plugins: [
    {
      name: "skip-assets-transform",
      transform(code, id) {
        // Vite should NOT try to parse/assets/*.js as ES modules
        if (id.includes("/assets/") && id.endsWith(".js")) {
          return { code, map: null };
        }
      },
    },
    pnpmInternalPathResolver(),
    tinperNextUiEsCompat(),
    babelRuntimeCorejs3Shim(),
    react()
  ],
  optimizeDeps: {
    exclude: ["@babel/runtime-corejs3"],
    include: ["@tinper/next-ui", "tne-tinpernextpro-fe"],
  },
  server: {
    host: true,
    port: 5173
  },
  preview: {
    host: true,
    port: 5173
  }
});
