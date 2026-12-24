#!/usr/bin/env python3
"""预览服务器：在 http.server 基础上给所有响应加 no-store，避免浏览器启发式缓存旧原型文件。

用法：python3 preview-server.py [port] [dir]
显式传 directory，目录被外部重建（如打包脚本）也不会失效。
"""
import functools
import http.server
import os
import socketserver
import sys


class NoStoreHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, must-revalidate')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        super().end_headers()


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8794
    directory = os.path.abspath(sys.argv[2]) if len(sys.argv) > 2 else os.getcwd()
    handler = functools.partial(NoStoreHandler, directory=directory)
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    with socketserver.ThreadingTCPServer(('127.0.0.1', port), handler) as httpd:
        print('serving %s with no-store on http://127.0.0.1:%d' % (directory, port), flush=True)
        httpd.serve_forever()


if __name__ == '__main__':
    main()
