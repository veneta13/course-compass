import pytest

from course_compass.recommender import config
from course_compass.recommender.matching import core_name, covers, languages


@pytest.mark.parametrize("name, expected", [
    ("Basic knowledge of Chinese characters", "chinese characters"),
    ("basic programming concepts", "programming"),
    ("basic knowledge on foundational concepts of information systems", "information systems"),
    ("Fundamentals of Databases (IN0008)", "databases"),
    ("Grundlagen: Datenbanken", "datenbanken"),
    ("Einführung in die Informatik 1", "informatik 1"),
    ("Analysis for Informatics", "analysis"),
    ("Physik für Elektroingenieure", "physik"),
    ("NLP", "natural language processing"),
    ("linear_algebra", "linear algebra"),
])
def test_core_name_drops_the_words_around_the_subject(name, expected):
    assert core_name(name) == expected


@pytest.mark.parametrize("name", [
    "user experience", "soft skills", "knowledge graphs", "foundation models", "solid mechanics",
    "planning for mobility justice", "machine learning for 3d geometry", "introduction"])
def test_core_name_keeps_words_that_belong_to_the_subject(name):
    assert core_name(name) == name


@pytest.mark.parametrize("name, expected", [
    ("C/C++/Python", {"c", "c++", "python"}), ("Programming (C,C)", {"c"}), ("R", {"r"}), ("Python3", {"python"}),
    ("JavaScript", {"javascript"}), ("German C1.1", set()), ("Vitamin C", set()), ("ready to go", set())])
def test_languages_named_in_a_topic(name, expected):
    assert languages(name) == expected


# (topic, skill): the embedding similarity isn't needed for these.
@pytest.mark.parametrize("topic, skill", [
    ("coding experience", "Python"),
    ("basic programming skills", "C++"),
    ("C programming", "C++"),
    ("object-oriented programming", "Java"),
    ("Deep Learning Frameworks (PyTorch, Keras, TensorFlow etc.)", "PyTorch"),
    ("object detection using ML", "Machine Learning"),
    ("version control", "Git"),
    ("German language skills", "German (native)"),
    ("English language proficiency", "Englisch (C1)"),
])
def test_skill_covers_topic(topic, skill):
    assert covers(topic, skill, 0.0, is_skill=True)


@pytest.mark.parametrize("topic, module", [
    ("basic programming", "Grundlagenpraktikum: Programmierung"),
    ("operating systems", "Basic Principles: Operating Systems and System Software"),
    ("Operating Systems", "Grundlagen: Betriebssysteme und Systemsoftware"),
    ("calculus", "Analysis for Informatics"),
    ("computer vision concepts", "Computer Vision III: Detection, Segmentation, and Tracking (IN2375)"),
])
def test_module_covers_topic(topic, module):
    assert covers(topic, module, 0.0)


def test_a_named_language_needs_that_language():
    assert not covers("Java", "Machine Learning", 0.99, is_skill=True)
    assert not covers("C++ programming", "C", 0.99, is_skill=True)
    assert not covers("Python programming", "Numerical Programming", 0.99)
    assert covers("Python programming", "Python (advanced)", 0.0, is_skill=True)


def test_one_shared_word_is_not_enough():
    assert not covers("networks", "Neural Networks", 0.6)
    assert not covers("calculus", "Image Analysis", 0.6)
    assert not covers("basic programming", "Machine Learning", 0.6, is_skill=True)


def test_similarity_decides_the_rest():
    threshold = config.PREREQ_MATCH_THRESHOLD
    assert covers("robotics", "Robotik", threshold)
    assert not covers("databases", "Machine Learning", threshold - 0.01, is_skill=True)
