// @vitest-environment node
import {expect, test} from 'vitest';
import {previewUpload} from '../src/scripts/page-release/preview.mjs';

const build = 'a'.repeat(40);
const state = () => ({build: {build}, upload: {build, channel: 'preview', deployment: {id: 'version'}}});

test('preview signing admits only the uploaded main build, and never a page that names a content set (RETIRE-PACKS RP10)', () => {
  expect(() => previewUpload(state(), build, true)).not.toThrow();
  expect(() => previewUpload({...state(), build: {build, contentBase: ''}}, build, true)).not.toThrow();
  expect(() => previewUpload(state(), build, false)).toThrow('origin/main');
  expect(() => previewUpload(state(), 'branch', true)).toThrow('origin/main');
  expect(() => previewUpload({}, build, true)).toThrow();
  expect(() => previewUpload({...state(), upload: undefined}, build, true)).toThrow();
  const wrongBuild = state(); wrongBuild.upload.build = 'b'.repeat(40);
  expect(() => previewUpload(wrongBuild, build, true)).toThrow('upload this page');
  const wrongChannel = {...state(), upload: {...state().upload, channel: 'staging'}};
  expect(() => previewUpload(wrongChannel, build, true)).toThrow();
  expect(() => previewUpload({...state(), build: {build, contentBase: 'https://cdn.example.test/content/0123456789abcdef/'}}, build, true)).toThrow('names a content set');
});
