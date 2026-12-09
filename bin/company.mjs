#!/usr/bin/env node
import { main } from '../src/cli/company.mjs';

process.exit(await main(process.argv.slice(2)));
