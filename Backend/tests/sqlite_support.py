import sqlite3

from carrental.sqlite_db import SCHEMA_SQL, Cursor


class SharedConnection:

    def __init__(self):
        self._conn = sqlite3.connect(":memory:", check_same_thread=False, isolation_level=None)
        self._conn.row_factory = sqlite3.Row
        self._conn.executescript(SCHEMA_SQL)
        self._conn.execute("BEGIN")

    def cursor(self):
        return Cursor(self._conn.cursor())

    def commit(self):
        self._conn.execute("COMMIT")
        self._conn.execute("BEGIN")

    def rollback(self):
        self._conn.execute("ROLLBACK")
        self._conn.execute("BEGIN")

    def close(self):
        pass

    def raw(self, sql, params=()):
        return self._conn.execute(sql, params)
