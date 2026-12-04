import {useRef, useState} from 'react';

// drop zone that also opens the file picker on click or Enter/Space
export function useFileDrop(onFiles) {
    const inputRef = useRef(null);
    const [dragging, setDragging] = useState(false);
    const openPicker = () => inputRef.current?.click();

    const inputProps = {
        ref: inputRef,
        type: 'file',
        className: 'hidden',
        onChange: (e) => {
            onFiles(e.target.files);
            e.target.value = ''; // so picking the same file again still fires onChange
        },
    };

    const dropZoneProps = {
        role: 'button',
        tabIndex: 0,
        onClick: openPicker,
        onKeyDown: (e) => (e.key === 'Enter' || e.key === ' ') && openPicker(),
        onDragOver: (e) => {
            e.preventDefault();
            setDragging(true);
        },
        onDragLeave: () => setDragging(false),
        onDrop: (e) => {
            e.preventDefault();
            setDragging(false);
            onFiles(e.dataTransfer.files);
        },
    };

    return {dragging, inputProps, dropZoneProps};
}
