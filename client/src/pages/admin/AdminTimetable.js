
import React, { useState, useEffect, useCallback } from 'react';

import {
    Box,
    Typography,
    Paper,
    Button,
    Alert,
    CircularProgress,
    FormControl,
    InputLabel,
    Select,
    MenuItem,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    Chip
} from '@mui/material';

const API_URL = 'http://localhost:5000';

const DAYS = [
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday'
];

const AdminTimetable = () => {

    const [files, setFiles] = useState({
        faculty: null,
        rooms: null,
        groups: null,
        courses: null
    });

    const [loading, setLoading] = useState(false);
    const [publishing, setPublishing] = useState(false);
    const [viewLoading, setViewLoading] = useState(false);

    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const [viewError, setViewError] = useState('');

    const [generatedTimetable, setGeneratedTimetable] =
        useState(null);

    const [publishedTimetable, setPublishedTimetable] =
        useState(null);

    const [selectedGroup, setSelectedGroup] = useState('ALL');

    const getAdminToken = () => {
        const admin = JSON.parse(
            localStorage.getItem('user') || 'null'
        );

        return admin?.token;
    };

    // Load the published timetable from MongoDB
    const fetchPublishedTimetable = useCallback(async () => {
        setViewLoading(true);
        setViewError('');

        try {
            const token = getAdminToken();

            if (!token) {
                throw new Error(
                    'Admin session not found. Please log in again.'
                );
            }

            const response = await fetch(
                `${API_URL}/api/timetable/admin`,
                {
                    headers: {
                        Authorization: `Bearer ${token}`
                    }
                }
            );

            const result = await response.json();

            if (response.status === 404) {
                setPublishedTimetable(null);
                return;
            }

            if (!response.ok || !result.success) {
                throw new Error(
                    result.message ||
                    'Unable to retrieve published timetable.'
                );
            }

            setPublishedTimetable(result);

        } catch (err) {
            setViewError(err.message);
        } finally {
            setViewLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchPublishedTimetable();
    }, [fetchPublishedTimetable]);

    const handleFileChange = (event, name) => {
        const selectedFile = event.target.files[0];

        setFiles(prev => ({
            ...prev,
            [name]: selectedFile || null
        }));

        setMessage('');
        setError('');
    };

    // Generate and automatically verify CSP timetable
    const handleGenerate = async () => {

        const requiredFiles = [
            'faculty',
            'rooms',
            'groups',
            'courses'
        ];

        const missingFiles = requiredFiles.filter(
            name => !files[name]
        );

        if (missingFiles.length > 0) {
            setError(
                `Please upload: ${missingFiles.join(', ')} CSV`
            );
            return;
        }

        setLoading(true);
        setError('');
        setMessage('');
        setGeneratedTimetable(null);

        try {
            const token = getAdminToken();

            if (!token) {
                throw new Error(
                    'Admin session not found. Please log in again.'
                );
            }

            const formData = new FormData();

            requiredFiles.forEach(name => {
                formData.append(name, files[name]);
            });

            const response = await fetch(
                `${API_URL}/api/timetable/generate`,
                {
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${token}`
                    },
                    body: formData
                }
            );

            const result = await response.json();

            if (!response.ok || !result.success) {
                const details = result.errors?.map(
                    err => typeof err === 'string'
                        ? err
                        : err.message
                ).filter(Boolean).join('; ');

                throw new Error(
                    details ||
                    result.message ||
                    'Timetable generation failed.'
                );
            }

            setGeneratedTimetable({
                ...result,
                draftStatus: result.draftStatus || 'DRAFT'
            });

            setMessage(
                `Timetable generated and saved as DRAFT. ` +
                `Total sessions: ${result.totalSessions}`
            );

        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    };

    // Publish the generated draft
    const handlePublish = async () => {

        if (
            !generatedTimetable?.timetableId ||
            generatedTimetable.draftStatus !== 'DRAFT' ||
            publishing
        ) {
            return;
        }

        setPublishing(true);
        setError('');
        setMessage('');

        try {
            const token = getAdminToken();

            if (!token) {
                throw new Error(
                    'Admin session not found. Please log in again.'
                );
            }

            const response = await fetch(
                `${API_URL}/api/timetable/${generatedTimetable.timetableId}/publish`,
                {
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${token}`
                    }
                }
            );

            const result = await response.json();

            if (!response.ok || !result.success) {
                throw new Error(
                    result.message ||
                    'Unable to publish timetable.'
                );
            }

            setGeneratedTimetable(prev => ({
                ...prev,
                draftStatus: 'PUBLISHED',
                publishedAt: result.publishedAt
            }));

            setMessage('Timetable published successfully!');

            // Immediately display the new published timetable
            await fetchPublishedTimetable();

        } catch (err) {
            setError(err.message);
        } finally {
            setPublishing(false);
        }
    };

    // Build the weekly timetable for a selected group
    const renderTimetable = (sessions) => {

        if (!sessions || sessions.length === 0) {
            return (
                <Alert severity="info">
                    No timetable sessions available.
                </Alert>
            );
        }

        const groups = [
            ...new Set(
                sessions.flatMap(
                    session => session.groupIds || []
                )
            )
        ].sort();

        const filteredSessions = selectedGroup === 'ALL'
            ? sessions
            : sessions.filter(
                session =>
                    session.groupIds?.includes(selectedGroup)
            );

        const maxPeriod = Math.max(
            0,
            ...sessions.map(
                session => session.period + session.duration - 1
            )
        );

        const periods = Array.from(
            { length: maxPeriod + 1 },
            (_, index) => index
        );

        return (
            <>
                <FormControl
                    sx={{ minWidth: 220, mb: 3 }}
                    size="small"
                >
                    <InputLabel>Filter by Group</InputLabel>

                    <Select
                        value={selectedGroup}
                        label="Filter by Group"
                        onChange={event =>
                            setSelectedGroup(event.target.value)
                        }
                    >
                        <MenuItem value="ALL">
                            All Groups
                        </MenuItem>

                        {groups.map(group => (
                            <MenuItem key={group} value={group}>
                                {group}
                            </MenuItem>
                        ))}
                    </Select>
                </FormControl>

                <TableContainer component={Paper}>
                    <Table size="small">
                        <TableHead>
                            <TableRow>
                                <TableCell>
                                    <strong>Day</strong>
                                </TableCell>

                                {periods.map(period => (
                                    <TableCell key={period}>
                                        <strong>
                                            Period {period + 1}
                                        </strong>
                                    </TableCell>
                                ))}
                            </TableRow>
                        </TableHead>

                        <TableBody>
                            {DAYS.map(day => (
                                <TableRow key={day}>
                                    <TableCell>
                                        <strong>{day}</strong>
                                    </TableCell>

                                    {periods.map(period => {

                                        const matchingSessions =
                                            filteredSessions.filter(
                                                session =>
                                                    session.day === day &&
                                                    period >= session.period &&
                                                    period <
                                                        session.period +
                                                        session.duration
                                            );

                                        return (
                                            <TableCell
                                                key={`${day}-${period}`}
                                                sx={{
                                                    minWidth: 150,
                                                    verticalAlign: 'top'
                                                }}
                                            >
                                                {matchingSessions.length === 0
                                                    ? '-'
                                                    : matchingSessions.map(
                                                        session => (
                                                            <Box
                                                                key={session.id}
                                                                sx={{
                                                                    mb: 1,
                                                                    p: 1,
                                                                    bgcolor:
                                                                        'primary.50',
                                                                    border: 1,
                                                                    borderColor:
                                                                        'divider',
                                                                    borderRadius: 1
                                                                }}
                                                            >
                                                                <Typography
                                                                    variant="body2"
                                                                    fontWeight="bold"
                                                                >
                                                                    {session.courseId}
                                                                </Typography>

                                                                <Typography
                                                                    variant="caption"
                                                                    display="block"
                                                                >
                                                                    Group: {
                                                                        session.groupIds?.join(', ')
                                                                    }
                                                                </Typography>

                                                                <Typography
                                                                    variant="caption"
                                                                    display="block"
                                                                >
                                                                    Faculty: {
                                                                        session.facultyIds?.join(', ')
                                                                    }
                                                                </Typography>

                                                                <Typography
                                                                    variant="caption"
                                                                    display="block"
                                                                >
                                                                    Room: {
                                                                        session.roomId
                                                                    }
                                                                </Typography>

                                                                {session.isLab && (
                                                                    <Chip
                                                                        label="LAB"
                                                                        size="small"
                                                                        sx={{ mt: 1 }}
                                                                    />
                                                                )}
                                                            </Box>
                                                        )
                                                    )
                                                }
                                            </TableCell>
                                        );
                                    })}
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </TableContainer>
            </>
        );
    };

    return (
        <Box sx={{ p: 3 }}>

            <Typography variant="h4" gutterBottom>
                University Timetable Generator
            </Typography>

            {/* CSV Upload Section */}
            <Paper sx={{ p: 3, mt: 3 }}>

                <Typography variant="h6" gutterBottom>
                    Upload Academic CSV Files
                </Typography>

                <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ mb: 3 }}
                >
                    Upload faculty, rooms, groups and courses
                    data to generate a university timetable.
                </Typography>

                {[
                    'faculty',
                    'rooms',
                    'groups',
                    'courses'
                ].map(name => (
                    <Box key={name} sx={{ mb: 3 }}>

                        <Typography
                            variant="subtitle1"
                            sx={{
                                mb: 1,
                                textTransform: 'capitalize'
                            }}
                        >
                            {name} CSV
                        </Typography>

                        <Button
                            variant="outlined"
                            component="label"
                            disabled={loading || publishing}
                        >
                            Choose File

                            <input
                                type="file"
                                hidden
                                accept=".csv,text/csv"
                                onChange={event =>
                                    handleFileChange(event, name)
                                }
                            />
                        </Button>

                        <Typography
                            variant="body2"
                            sx={{ mt: 1 }}
                        >
                            {files[name]
                                ? files[name].name
                                : 'No file selected'}
                        </Typography>

                    </Box>
                ))}

                {error && (
                    <Alert severity="error" sx={{ mb: 2 }}>
                        {error}
                    </Alert>
                )}

                {message && (
                    <Alert severity="success" sx={{ mb: 2 }}>
                        {message}
                    </Alert>
                )}

                <Button
                    variant="contained"
                    onClick={handleGenerate}
                    disabled={loading || publishing}
                >
                    {loading
                        ? <CircularProgress size={24} color="inherit" />
                        : 'Generate Timetable'
                    }
                </Button>

                {/* Generated Draft */}
                {generatedTimetable && (
                    <Paper sx={{ p: 3, mt: 3 }}>

                        <Typography variant="h6" gutterBottom>
                            Generated Timetable
                        </Typography>

                        <Typography>
                            Status: {generatedTimetable.draftStatus}
                        </Typography>

                        <Typography>
                            Total Sessions: {
                                generatedTimetable.totalSessions
                            }
                        </Typography>

                        <Typography>
                            Verification: {
                                generatedTimetable.verification?.valid
                                    ? 'Passed'
                                    : 'Failed'
                            }
                        </Typography>

                        <Typography
                            variant="body2"
                            sx={{ mt: 2 }}
                        >
                            Timetable ID: {
                                generatedTimetable.timetableId
                            }
                        </Typography>

                        {generatedTimetable.draftStatus === 'DRAFT' && (
                            <Button
                                variant="contained"
                                color="success"
                                sx={{ mt: 3 }}
                                onClick={handlePublish}
                                disabled={publishing || loading}
                            >
                                {publishing
                                    ? <CircularProgress
                                        size={24}
                                        color="inherit"
                                    />
                                    : 'Publish Timetable'
                                }
                            </Button>
                        )}

                        {generatedTimetable.draftStatus ===
                            'PUBLISHED' && (
                            <Alert severity="success" sx={{ mt: 3 }}>
                                This timetable has been published.
                            </Alert>
                        )}

                        {/* Preview the newly generated draft */}
                        {generatedTimetable.draftStatus === 'DRAFT' &&
                            Array.isArray(generatedTimetable.timetable) && (
                            <Box sx={{ mt: 3 }}>
                                <Typography variant="h6" gutterBottom>
                                    Draft Timetable Preview
                                </Typography>

                                {renderTimetable(
                                    generatedTimetable.timetable
                                )}
                            </Box>
                        )}
                    </Paper>
                )}
            </Paper>

            {/* Published Timetable Section */}
            <Paper sx={{ p: 3, mt: 3 }}>

                <Typography variant="h6" gutterBottom>
                    Published University Timetable
                </Typography>

                {viewLoading && (
                    <CircularProgress sx={{ my: 2 }} />
                )}

                {viewError && (
                    <Alert severity="error" sx={{ my: 2 }}>
                        {viewError}
                    </Alert>
                )}

                {!viewLoading && !viewError &&
                    !publishedTimetable && (
                    <Alert severity="info" sx={{ mt: 2 }}>
                        No published timetable available.
                    </Alert>
                )}

                {publishedTimetable && (
                    <>
                        <Box sx={{ mb: 3 }}>
                            <Chip
                                label={publishedTimetable.status}
                                color="success"
                                sx={{ mr: 2 }}
                            />

                            <Typography
                                variant="body2"
                                component="span"
                            >
                                Total Sessions: {
                                    publishedTimetable.totalSessions
                                }
                            </Typography>
                        </Box>

                        {renderTimetable(
                            publishedTimetable.timetable
                        )}
                    </>
                )}

            </Paper>

        </Box>
    );
};

export default AdminTimetable;
